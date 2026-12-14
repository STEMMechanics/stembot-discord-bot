import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';

import type { ButtonGameBoard, ButtonGameInteraction } from '../src/services/button-games.js';
import {
  PersistentConnectFourService,
  type ConnectFourConfig,
  type ConnectFourPublisher,
} from '../src/services/connect-four.js';
import type { JsonState, StateStore } from '../src/state/state-store.js';

const logger = pino({ level: 'silent' });
const config: ConnectFourConfig = {
  enabled: true,
  channelId: 'game-channel',
  retryIntervalMs: 300000,
  idleTimeoutMs: 259200000,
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

function createInteraction(
  userId: string,
  customId: string,
  messageId = 'board-0',
): ButtonGameInteraction {
  return {
    channelId: 'game-channel',
    messageId,
    userId,
    customId,
    update: vi.fn<(board: ButtonGameBoard) => Promise<void>>().mockResolvedValue(undefined),
    reply: vi.fn().mockResolvedValue(undefined),
  };
}

function createService(
  state: MemoryStateStore,
  publisher: ConnectFourPublisher = {
    send: vi.fn().mockResolvedValue('board-0'),
    edit: vi.fn().mockResolvedValue(true),
  },
): PersistentConnectFourService {
  return new PersistentConnectFourService({
    config,
    publisher,
    state,
    logger,
    idFactory: vi.fn().mockReturnValueOnce('game-1').mockReturnValue('game-next'),
    random: () => 0,
  });
}

describe('Connect 4 service', () => {
  it('posts a persistent board and responds with a bot move', async () => {
    const state = new MemoryStateStore();
    const publisher = {
      send: vi.fn().mockResolvedValue('board-0'),
      edit: vi.fn().mockResolvedValue(true),
    };
    const service = createService(state, publisher);

    await service.initialize();
    const move = createInteraction('user-1', 'connect4:game-1:0');
    await service.handleButton(move);

    expect(publisher.send).toHaveBeenCalledWith(
      'game-channel',
      expect.objectContaining({ content: expect.stringContaining('claim this round') }),
    );
    expect(move.update).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining('STEMBot played column **4**.') }),
    );
    expect(state.state).toMatchObject({
      connectFour: { game: { boardMessageId: 'board-0', playerId: 'user-1' } },
    });
  });

  it('rejects stale boards and clicks from another player', async () => {
    const state = new MemoryStateStore();
    const service = createService(state);
    await service.initialize();

    const stale = createInteraction('user-1', 'connect4:game-1:0', 'old-board');
    await service.handleButton(stale);
    const firstMove = createInteraction('user-1', 'connect4:game-1:0');
    await service.handleButton(firstMove);
    const otherPlayer = createInteraction('user-2', 'connect4:game-1:1');
    await service.handleButton(otherPlayer);

    expect(stale.reply).toHaveBeenCalledWith('That Connect 4 board is no longer active.');
    expect(otherPlayer.reply).toHaveBeenCalledWith(
      'This round is being played by <@user-1>. Wait for the next round.',
    );
  });

  it('lets a moderator reset the active round and starts a fresh board', async () => {
    const state = new MemoryStateStore();
    const publisher = {
      send: vi.fn().mockResolvedValueOnce('board-0').mockResolvedValueOnce('board-1'),
      edit: vi.fn().mockResolvedValue(true),
    };
    const service = createService(state, publisher);
    await service.initialize();

    await service.handleButton(createInteraction('user-1', 'connect4:game-1:0'));

    await expect(service.resetRound()).resolves.toBe(true);
    expect(publisher.edit).toHaveBeenCalledWith(
      'game-channel',
      'board-0',
      expect.objectContaining({
        content: expect.stringContaining('This round was reset by a moderator.'),
        rows: expect.arrayContaining([
          expect.objectContaining({
            buttons: expect.arrayContaining([expect.objectContaining({ disabled: true })]),
          }),
        ]),
      }),
    );
    expect(publisher.send).toHaveBeenLastCalledWith(
      'game-channel',
      expect.objectContaining({
        content: expect.stringContaining('A moderator reset Connect 4.'),
      }),
    );
    expect(state.state).toMatchObject({
      connectFour: {
        game: {
          id: 'game-next',
          boardMessageId: 'board-1',
          board: Array.from({ length: 42 }, () => null),
        },
      },
    });
  });

  it('does not mark an unstarted round as reset', async () => {
    const state = new MemoryStateStore();
    const publisher = {
      send: vi.fn().mockResolvedValueOnce('board-0').mockResolvedValueOnce('board-1'),
      edit: vi.fn().mockResolvedValue(true),
    };
    const service = createService(state, publisher);
    await service.initialize();

    await expect(service.resetRound()).resolves.toBe(true);

    expect(publisher.edit).not.toHaveBeenCalled();
    expect(publisher.send).toHaveBeenLastCalledWith(
      'game-channel',
      expect.objectContaining({
        content: expect.stringContaining('A moderator reset Connect 4.'),
      }),
    );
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

    const service = createService(state, publisher);
    await service.initialize();
    async function expire() {
      (state.state.connectFour as { game: { startedAt: string } }).game.startedAt =
        '2020-01-01T00:00:00Z';
      await service.checkInactivity();
    }
    await expire();
    expect(state.state).toMatchObject({ connectFour: { idleRounds: 1, game: expect.any(Object) } });
    await expire();
    expect(state.state).toMatchObject({ connectFour: { idleRounds: 2, game: null } });
    expect(publisher.send).toHaveBeenLastCalledWith(
      'game-channel',
      expect.objectContaining({ content: expect.stringContaining('Type **play**') }),
    );
    const pausedPosts = publisher.send.mock.calls.length;
    const restartedState = new MemoryStateStore();
    restartedState.state = structuredClone(state.state);
    const restarted = createService(restartedState, publisher);
    await restarted.initialize();
    await restarted.checkInactivity();
    await restarted.ensureRound();
    await restarted.handlePlayRequest('other', 'play');
    expect(publisher.send).toHaveBeenCalledTimes(pausedPosts);
    await Promise.all([
      restarted.handlePlayRequest('game-channel', '  PLAY  '),
      restarted.handlePlayRequest('game-channel', '  PLAY  '),
    ]);
    expect(restartedState.state).toMatchObject({
      connectFour: { idleRounds: 0, game: expect.any(Object) },
    });
    expect(publisher.send).toHaveBeenCalledTimes(pausedPosts + 1);
  });
});
