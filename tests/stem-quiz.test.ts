import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';

import type { StemQuizEngine, StemQuizQuestion } from '../src/integrations/openai-quiz.js';
import {
  formatStemQuizQuestion,
  PersistentStemQuizService,
  type StemQuizConfig,
  type StemQuizMessage,
  type StemQuizPublisher,
} from '../src/services/stem-quiz.js';
import type { JsonState, StateStore } from '../src/state/state-store.js';

const logger = pino({ level: 'silent' });
const config: StemQuizConfig = {
  enabled: true,
  channelId: 'quiz-channel',
  maxWrongAnswers: 5,
  targetAgeMin: 8,
  targetAgeMax: 14,
  olderAgeMax: 18,
  olderPlayerRate: 0.15,
  topic: 'mixed STEM',
  retryIntervalMs: 300000,
};

class MemoryStateStore implements StateStore<JsonState> {
  public state: JsonState = {};

  public async load(): Promise<JsonState> {
    return this.state;
  }

  public async save(state: JsonState): Promise<void> {
    this.state = state;
  }
}

function question(answer: string, prompt = `What is the answer ${answer}?`): StemQuizQuestion {
  return {
    prompt,
    answer,
    acceptedAnswers: [answer],
    explanation: `The answer is ${answer}.`,
  };
}

function createMessage(
  authorId: string,
  id: string,
  content: string,
  overrides: Partial<StemQuizMessage> = {},
): StemQuizMessage {
  return {
    id,
    channelId: 'quiz-channel',
    authorId,
    authorIsBot: false,
    content,
    react: vi.fn().mockResolvedValue(undefined),
    reply: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function createService(
  state: MemoryStateStore,
  engine: StemQuizEngine,
  publisher: StemQuizPublisher = { send: vi.fn().mockResolvedValue('question-message-1') },
  options: Partial<StemQuizConfig> = {},
): PersistentStemQuizService {
  return new PersistentStemQuizService({
    config: { ...config, ...options },
    engine,
    publisher,
    state,
    logger,
    clock: () => new Date('2026-10-23T02:00:00.000Z'),
    random: () => 0.9,
    idFactory: vi
      .fn<() => string>()
      .mockReturnValueOnce('question-1')
      .mockReturnValueOnce('question-2')
      .mockReturnValue('question-n'),
  });
}

describe('STEM quiz service', () => {
  it('renders true-false and multiple-choice question formats', () => {
    expect(
      formatStemQuizQuestion(
        {
          type: 'true-false',
          prompt: 'The Earth orbits the Sun.',
          answer: 'True',
          acceptedAnswers: ['true'],
          explanation: 'Earth orbits the Sun.',
        },
        1,
      ),
    ).toContain('**True or false?**');
    expect(
      formatStemQuizQuestion(
        {
          type: 'multiple-choice',
          prompt: 'Which planet is closest to the Sun?',
          options: ['Earth', 'Mercury', 'Mars'],
          answer: 'Mercury',
          acceptedAnswers: ['Mercury'],
          explanation: 'Mercury is closest to the Sun.',
        },
        2,
      ),
    ).toContain('A) Earth\nB) Mercury\nC) Mars');
    expect(formatStemQuizQuestion(question('water'), 3)).toContain(
      '*You can ask for a hint or skip this question.*',
    );
  });

  it('checks true-false and multiple-choice selections locally', async () => {
    const state = new MemoryStateStore();
    const multipleChoiceQuestion: StemQuizQuestion = {
      type: 'multiple-choice',
      prompt: 'Which planet is closest to the Sun?',
      options: ['Earth', 'Mercury', 'Mars'],
      answer: 'Mercury',
      acceptedAnswers: ['Mercury'],
      explanation: 'Mercury is closest to the Sun.',
    };
    const engine: StemQuizEngine = {
      generateQuestion: vi
        .fn()
        .mockResolvedValueOnce(multipleChoiceQuestion)
        .mockResolvedValue(question('gravity')),
      evaluateAnswer: vi.fn(),
    };
    const publisher = { send: vi.fn().mockResolvedValue('question-message-1') };
    const service = createService(state, engine, publisher);

    await service.initialize();
    await service.handleMessage(createMessage('user-1', 'answer-1', 'B'));

    expect(engine.evaluateAnswer).not.toHaveBeenCalled();
    expect(publisher.send.mock.calls[0]?.[1]).toContain('A) Earth\nB) Mercury\nC) Mars');
    expect(state.state).toMatchObject({ stemQuiz: { scores: { 'user-1': 1 } } });
  });

  it('posts an age-targeted question when the game starts', async () => {
    const state = new MemoryStateStore();
    const engine: StemQuizEngine = {
      generateQuestion: vi.fn().mockResolvedValue(question('water')),
      evaluateAnswer: vi.fn(),
    };
    const publisher = { send: vi.fn().mockResolvedValue('question-message-1') };
    const service = createService(state, engine, publisher);

    await service.initialize();

    expect(engine.generateQuestion).toHaveBeenCalledWith({
      topic: 'mixed STEM',
      targetAgeMin: 8,
      targetAgeMax: 14,
      olderAgeMax: 18,
      olderPlayerChallenge: false,
      questionType: 'short-answer',
    });
    expect(publisher.send).toHaveBeenCalledWith(
      'quiz-channel',
      expect.stringContaining('🧠 **Question 1**'),
    );
    expect(publisher.send.mock.calls[0]?.[1]).not.toContain(
      'The first correct answer earns 1 point',
    );
    expect(state.state).toMatchObject({
      stemQuiz: {
        nextQuestionNumber: 2,
        question: {
          id: 'question-1',
          messageId: 'question-message-1',
          wrongAttempts: 0,
        },
      },
    });
  });

  it('awards the first exact answer and posts the next question', async () => {
    const state = new MemoryStateStore();
    const engine: StemQuizEngine = {
      generateQuestion: vi
        .fn()
        .mockResolvedValueOnce(question('water'))
        .mockResolvedValueOnce(question('gravity')),
      evaluateAnswer: vi.fn(),
    };
    const publisher = {
      send: vi
        .fn()
        .mockResolvedValueOnce('question-message-1')
        .mockResolvedValueOnce('question-message-2'),
    };
    const service = createService(state, engine, publisher);
    const answer = createMessage('user-1', 'answer-1', 'Water');

    await service.initialize();
    await service.handleMessage(answer);

    expect(answer.react).toHaveBeenCalledWith('✅');
    expect(engine.evaluateAnswer).not.toHaveBeenCalled();
    expect(publisher.send).toHaveBeenLastCalledWith(
      'quiz-channel',
      expect.stringContaining('What is the answer gravity?'),
    );
    const nextQuestionMessage = String(publisher.send.mock.calls[1]?.[1]);
    expect(nextQuestionMessage).toContain('🎉 <@user-1> got it! **water** was correct.');
    expect(nextQuestionMessage).not.toMatch(/\bpoints?\b/i);
    expect(state.state).toMatchObject({
      stemQuiz: {
        question: { answer: 'gravity', questionNumber: 2 },
        scores: { 'user-1': 1 },
      },
    });
    await expect(service.getLeaderboard(3)).resolves.toEqual([{ userId: 'user-1', score: 1 }]);
  });

  it('provides a hint without counting it as an answer', async () => {
    const state = new MemoryStateStore();
    const multipleChoiceQuestion: StemQuizQuestion = {
      type: 'multiple-choice',
      prompt: 'Which planet is closest to the Sun?',
      options: ['Earth', 'Mercury', 'Mars'],
      answer: 'Mercury',
      acceptedAnswers: ['Mercury'],
      explanation: 'Mercury is closest to the Sun.',
    };
    const generateHint = vi
      .fn<NonNullable<StemQuizEngine['generateHint']>>()
      .mockResolvedValue('Think about the planet nearest to the Sun.');
    const engine: StemQuizEngine = {
      generateQuestion: vi.fn().mockResolvedValue(multipleChoiceQuestion),
      evaluateAnswer: vi.fn(),
      generateHint,
    };
    const service = createService(state, engine);
    const hint = createMessage('user-1', 'hint-1', 'hint');

    await service.initialize();
    await service.handleMessage(hint);

    expect(generateHint).toHaveBeenCalledWith(expect.objectContaining({ answer: 'Mercury' }), []);
    expect(hint.reply).toHaveBeenCalledWith('💡 Hint: Think about the planet nearest to the Sun.');
    expect(hint.react).not.toHaveBeenCalled();
    expect(engine.evaluateAnswer).not.toHaveBeenCalled();
    expect(state.state).toMatchObject({
      stemQuiz: {
        question: {
          answer: 'Mercury',
          wrongAttempts: 0,
          hints: ['Think about the planet nearest to the Sun.'],
        },
      },
    });
  });

  it('skips the active question when asked', async () => {
    const state = new MemoryStateStore();
    const engine: StemQuizEngine = {
      generateQuestion: vi
        .fn()
        .mockResolvedValueOnce(question('water'))
        .mockResolvedValueOnce(question('gravity')),
      evaluateAnswer: vi.fn(),
    };
    const publisher = {
      send: vi
        .fn()
        .mockResolvedValueOnce('question-message-1')
        .mockResolvedValueOnce('question-message-2'),
    };
    const service = createService(state, engine, publisher);

    await service.initialize();
    const skip = createMessage('user-1', 'skip-1', 'skip');
    await service.handleMessage(skip);

    expect(skip.react).not.toHaveBeenCalled();
    expect(publisher.send).toHaveBeenCalledTimes(2);
    expect(publisher.send.mock.calls[1]?.[1]).toContain(
      '⏭️ Question skipped. The answer was **water**.',
    );
    expect(state.state).toMatchObject({
      stemQuiz: { question: { answer: 'gravity', questionNumber: 2 } },
    });
  });

  it('ends a true-false question after the first incorrect answer', async () => {
    const state = new MemoryStateStore();
    const trueFalseQuestion: StemQuizQuestion = {
      type: 'true-false',
      prompt: 'The Earth orbits the Sun.',
      answer: 'True',
      acceptedAnswers: ['true'],
      explanation: 'Earth orbits the Sun.',
    };
    const engine: StemQuizEngine = {
      generateQuestion: vi
        .fn()
        .mockResolvedValueOnce(trueFalseQuestion)
        .mockResolvedValueOnce(question('gravity')),
      evaluateAnswer: vi.fn().mockResolvedValue('incorrect'),
    };
    const publisher = {
      send: vi
        .fn()
        .mockResolvedValueOnce('question-message-1')
        .mockResolvedValueOnce('question-message-2'),
    };
    const service = createService(state, engine, publisher);
    const incorrect = createMessage('user-1', 'false-1', 'False');

    await service.initialize();
    await service.handleMessage(incorrect);

    expect(incorrect.react).toHaveBeenCalledWith('❌');
    expect(engine.evaluateAnswer).not.toHaveBeenCalled();
    expect(publisher.send).toHaveBeenCalledTimes(2);
    expect(state.state).toMatchObject({
      stemQuiz: { question: { answer: 'gravity', questionNumber: 2 } },
    });
  });

  it('ends a multiple-choice question when every option but one is wrong', async () => {
    const state = new MemoryStateStore();
    const multipleChoiceQuestion: StemQuizQuestion = {
      type: 'multiple-choice',
      prompt: 'Which option is correct?',
      options: ['Alpha', 'Beta', 'Gamma', 'Delta'],
      answer: 'Delta',
      acceptedAnswers: ['Delta'],
      explanation: 'Delta is the correct option.',
    };
    const engine: StemQuizEngine = {
      generateQuestion: vi
        .fn()
        .mockResolvedValueOnce(multipleChoiceQuestion)
        .mockResolvedValueOnce(question('gravity')),
      evaluateAnswer: vi.fn(),
    };
    const publisher = {
      send: vi
        .fn()
        .mockResolvedValueOnce('question-message-1')
        .mockResolvedValueOnce('question-message-2'),
    };
    const service = createService(state, engine, publisher);

    await service.initialize();
    await service.handleMessage(createMessage('user-1', 'choice-1', 'A'));
    await service.handleMessage(createMessage('user-2', 'choice-2', 'B'));
    await service.handleMessage(createMessage('user-3', 'choice-3', 'C'));

    expect(publisher.send).toHaveBeenCalledTimes(2);
    expect(publisher.send.mock.calls[1]?.[1]).toContain('The answer was **Delta**.');
    expect(state.state).toMatchObject({
      stemQuiz: { question: { answer: 'gravity', questionNumber: 2 } },
    });
  });

  it('skips an answer that was sent before the replacement question was posted', async () => {
    const state = new MemoryStateStore();
    const engine: StemQuizEngine = {
      generateQuestion: vi
        .fn()
        .mockResolvedValueOnce(question('water'))
        .mockResolvedValueOnce(question('gravity')),
      evaluateAnswer: vi.fn(),
    };
    const publisher = {
      send: vi.fn().mockResolvedValueOnce('200').mockResolvedValueOnce('400'),
    };
    const service = createService(state, engine, publisher);
    const first = createMessage('user-1', '300', 'water');
    const stale = createMessage('user-2', '350', 'water');

    await service.initialize();
    await service.handleMessage(first);
    await service.handleMessage(stale);

    expect(first.react).toHaveBeenCalledWith('✅');
    expect(stale.react).not.toHaveBeenCalled();
    expect(engine.evaluateAnswer).not.toHaveBeenCalled();
    expect(state.state).toMatchObject({
      stemQuiz: {
        question: { answer: 'gravity', messageId: '400', wrongAttempts: 0 },
        scores: { 'user-1': 1 },
      },
    });
  });

  it('passes recent questions to the generator and regenerates an exact duplicate', async () => {
    const state = new MemoryStateStore();
    const generateQuestion = vi
      .fn<StemQuizEngine['generateQuestion']>()
      .mockResolvedValueOnce(question('water'))
      .mockResolvedValueOnce(question('water'))
      .mockResolvedValueOnce(question('gravity'));
    const engine: StemQuizEngine = {
      generateQuestion,
      evaluateAnswer: vi.fn(),
    };
    const publisher = {
      send: vi
        .fn()
        .mockResolvedValueOnce('question-message-1')
        .mockResolvedValueOnce('question-message-2'),
    };
    const service = createService(state, engine, publisher);

    await service.initialize();
    await service.handleMessage(createMessage('user-1', 'answer-1', 'water'));

    expect(generateQuestion).toHaveBeenCalledTimes(3);
    expect(generateQuestion.mock.calls[1]?.[0]).toMatchObject({
      avoidQuestions: [{ prompt: 'What is the answer water?', answer: 'water' }],
    });
    expect(generateQuestion.mock.calls[2]?.[0]).toMatchObject({
      avoidQuestions: [{ prompt: 'What is the answer water?', answer: 'water' }],
    });
    expect(state.state).toMatchObject({
      stemQuiz: {
        question: { answer: 'gravity' },
        recentQuestions: [
          { prompt: 'What is the answer water?', answer: 'water' },
          { prompt: 'What is the answer gravity?', answer: 'gravity' },
        ],
      },
    });
  });

  it('uses AI evaluation for a natural-language answer and awards only once', async () => {
    const state = new MemoryStateStore();
    const engine: StemQuizEngine = {
      generateQuestion: vi
        .fn()
        .mockResolvedValueOnce(question('observer'))
        .mockResolvedValueOnce(question('gravity')),
      evaluateAnswer: vi.fn().mockResolvedValue('correct'),
    };
    const publisher = { send: vi.fn().mockResolvedValue('question-message-1') };
    const service = createService(state, engine, publisher);
    const answer = createMessage('user-1', 'answer-1', 'It is the block that watches updates');

    await service.initialize();
    await service.handleMessage(answer);
    await service.handleMessage(answer);

    expect(engine.evaluateAnswer).toHaveBeenCalledOnce();
    expect(answer.react).toHaveBeenCalledWith('✅');
    expect(state.state).toMatchObject({ stemQuiz: { scores: { 'user-1': 1 } } });
  });

  it('keeps the question open for four wrong answers and reveals it on the fifth', async () => {
    const state = new MemoryStateStore();
    const engine: StemQuizEngine = {
      generateQuestion: vi
        .fn()
        .mockResolvedValueOnce(question('water'))
        .mockResolvedValueOnce(question('gravity')),
      evaluateAnswer: vi.fn().mockResolvedValue('incorrect'),
    };
    const publisher = {
      send: vi
        .fn()
        .mockResolvedValueOnce('question-message-1')
        .mockResolvedValueOnce('question-message-2'),
    };
    const service = createService(state, engine, publisher);
    await service.initialize();

    for (let index = 1; index <= 4; index += 1) {
      await service.handleMessage(createMessage(`user-${index}`, `wrong-${index}`, 'Nope'));
    }

    expect(publisher.send).toHaveBeenCalledOnce();
    expect(state.state).toMatchObject({
      stemQuiz: { question: { answer: 'water', wrongAttempts: 4 } },
    });

    const fifth = createMessage('user-5', 'wrong-5', 'Still nope');
    await service.handleMessage(fifth);

    expect(fifth.react).toHaveBeenCalledWith('❌');
    expect(publisher.send).toHaveBeenLastCalledWith(
      'quiz-channel',
      expect.stringContaining('The answer was **water**.'),
    );
    expect(state.state).toMatchObject({
      stemQuiz: { question: { answer: 'gravity', wrongAttempts: 0 } },
    });
  });

  it('does not change the question for an unclear answer', async () => {
    const state = new MemoryStateStore();
    const engine: StemQuizEngine = {
      generateQuestion: vi.fn().mockResolvedValue(question('water')),
      evaluateAnswer: vi.fn().mockResolvedValue('unclear'),
    };
    const service = createService(state, engine);
    const answer = createMessage('user-1', 'unclear-1', 'Maybe?');

    await service.initialize();
    await service.handleMessage(answer);

    expect(answer.react).toHaveBeenCalledWith('🤔');
    expect(state.state).toMatchObject({
      stemQuiz: { question: { answer: 'water', wrongAttempts: 0 } },
    });
  });

  it('acknowledges an evaluator failure without consuming an attempt', async () => {
    const state = new MemoryStateStore();
    const engine: StemQuizEngine = {
      generateQuestion: vi.fn().mockResolvedValue(question('water')),
      evaluateAnswer: vi.fn().mockRejectedValue(new Error('OpenAI unavailable')),
    };
    const service = createService(state, engine);
    const answer = createMessage('user-1', 'failed-evaluation-1', 'Water, I think');

    await service.initialize();
    await service.handleMessage(answer);

    expect(answer.react).toHaveBeenCalledWith('⚠️');
    expect(state.state).toMatchObject({
      stemQuiz: { question: { answer: 'water', wrongAttempts: 0 } },
    });
  });

  it('does not replace an active question after a restart', async () => {
    const state = new MemoryStateStore();
    const engine: StemQuizEngine = {
      generateQuestion: vi.fn().mockResolvedValue(question('water')),
      evaluateAnswer: vi.fn(),
    };
    const publisher = { send: vi.fn().mockResolvedValue('question-message-1') };
    const firstService = createService(state, engine, publisher);
    await firstService.initialize();

    const restartedService = createService(state, engine, publisher);
    await restartedService.initialize();

    expect(engine.generateQuestion).toHaveBeenCalledOnce();
    expect(publisher.send).toHaveBeenCalledOnce();
  });

  it('reveals an unanswered question after the idle timeout without changing scores', async () => {
    const state = new MemoryStateStore();
    const engine: StemQuizEngine = {
      generateQuestion: vi
        .fn()
        .mockResolvedValueOnce(question('water'))
        .mockResolvedValueOnce(question('gravity')),
      evaluateAnswer: vi.fn(),
    };
    const publisher = {
      send: vi
        .fn()
        .mockResolvedValueOnce('question-message-1')
        .mockResolvedValueOnce('question-message-2'),
    };
    const service = createService(state, engine, publisher, { idleTimeoutMs: 3 * 86_400_000 });

    await service.initialize();
    const quizState = state.state.stemQuiz as { question: { askedAt: string } };
    quizState.question.askedAt = '2026-10-19T02:00:00.000Z';
    await service.checkInactivity();

    expect(publisher.send).toHaveBeenCalledTimes(2);
    expect(publisher.send.mock.calls[1]?.[1]).toContain(
      '💥 This one was too tough for everyone! The answer was **water**.',
    );
    expect(state.state).toMatchObject({
      stemQuiz: {
        question: { answer: 'gravity', questionNumber: 2 },
        scores: {},
      },
    });
  });
  it('pauses on the second quiet round and resumes once after a restart', async () => {
    const state = new MemoryStateStore();
    const publisher = {
      send: vi
        .fn()
        .mockResolvedValueOnce('100')
        .mockResolvedValueOnce('200')
        .mockResolvedValueOnce('300')
        .mockResolvedValueOnce('350')
        .mockResolvedValue('500'),
      edit: vi.fn().mockResolvedValue(true),
    };
    const generator = {
      generateQuestion: vi
        .fn()
        .mockResolvedValueOnce(question('water'))
        .mockResolvedValueOnce(question('gravity'))
        .mockResolvedValueOnce(question('oxygen')),
      evaluateAnswer: vi.fn().mockResolvedValue('incorrect'),
    };
    const service = createService(state, generator, publisher);
    await service.initialize();
    async function expire() {
      (state.state.stemQuiz as { question: { askedAt: string } }).question.askedAt =
        '2020-01-01T00:00:00Z';
      await service.checkInactivity();
    }
    await expire();
    expect(state.state).toMatchObject({
      stemQuiz: { idleRounds: 1, question: expect.any(Object) },
    });
    await expire();
    expect(state.state).toMatchObject({ stemQuiz: { idleRounds: 2, question: null } });
    expect(publisher.send).toHaveBeenLastCalledWith(
      'quiz-channel',
      expect.stringContaining('Type **play**'),
    );
    const pausedPosts = publisher.send.mock.calls.length;
    const restartedState = new MemoryStateStore();
    restartedState.state = structuredClone(state.state);
    const restarted = createService(restartedState, generator, publisher);
    await restarted.initialize();
    await restarted.checkInactivity();
    await restarted.ensureQuestion();
    await restarted.handleMessage({
      ...createMessage('player', '201', '  PLAY  '),
      channelId: 'other',
    });
    expect(publisher.send).toHaveBeenCalledTimes(pausedPosts);
    await Promise.all([
      restarted.handleMessage(createMessage('player', '201', '  PLAY  ')),
      restarted.handleMessage(createMessage('player', '201', '  PLAY  ')),
    ]);
    expect(restartedState.state).toMatchObject({
      stemQuiz: { idleRounds: 0, question: expect.any(Object) },
    });
    expect(publisher.send).toHaveBeenCalledTimes(pausedPosts + 1);
  });

  it('breaks the idle streak on a valid wrong answer and respects a zero override', async () => {
    const state = new MemoryStateStore();
    const engine = {
      generateQuestion: vi
        .fn()
        .mockResolvedValueOnce(question('a'))
        .mockResolvedValueOnce(question('b'))
        .mockResolvedValueOnce(question('c'))
        .mockResolvedValueOnce(question('d')),
      evaluateAnswer: vi.fn().mockResolvedValue('incorrect'),
    };
    const publisher = { send: vi.fn().mockResolvedValue('100') };
    const service = createService(state, engine, publisher);
    async function expire() {
      (state.state.stemQuiz as { question: { askedAt: string } }).question.askedAt =
        '2020-01-01T00:00:00Z';
      await service.checkInactivity();
    }
    await service.initialize();
    await expire();
    await service.handleMessage(createMessage('user', '200', 'an incorrect attempt'));
    expect(state.state).toMatchObject({
      stemQuiz: { idleRounds: 0, question: { wrongAttempts: 1 } },
    });
    await expire();
    expect(state.state).toMatchObject({ stemQuiz: { idleRounds: 0, question: { answer: 'c' } } });
    (state.state.stemQuiz as { idleRounds: number }).idleRounds = 2;
    const noPause = createService(state, engine, publisher, { pauseAfterIdleRounds: 0 });
    (state.state.stemQuiz as { question: { askedAt: string } }).question.askedAt =
      '2020-01-01T00:00:00Z';
    await noPause.checkInactivity();
    expect(state.state).toMatchObject({ stemQuiz: { idleRounds: 0, question: { answer: 'd' } } });
  });
});
