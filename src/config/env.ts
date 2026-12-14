import { DEFAULT_PAUSE_AFTER_IDLE_ROUNDS } from '../services/minigame-idle.js';
import 'dotenv/config';

import { z } from 'zod';

import type { ChatDiscordBridgeConfig } from '../http/chat-discord-bridge.js';
import type { CodeFixDifficulty } from '../integrations/openai-code-fix.js';
import type { WordRevealDifficulty } from '../integrations/openai-word-reveal.js';

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace'] as const;
const ENVIRONMENTS = ['development', 'test', 'production'] as const;
const DEFAULT_MYSTERY_LAB_TOPIC =
  'a varied mix of animals, nature, food, places, everyday objects, hobbies, stories, music, sport, inventions, science and technology';

const optionalDiscordId = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().regex(/^\d+$/, 'must be a Discord ID').optional(),
);

const optionalSecret = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().min(1).optional(),
);

const optionalUrl = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().url().optional(),
);

function booleanFromEnvironment(defaultValue: boolean) {
  return z.preprocess((value) => {
    if (value === undefined || value === '') {
      return defaultValue;
    }

    if (typeof value === 'boolean') {
      return value;
    }

    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      if (['1', 'true', 'yes', 'on'].includes(normalized)) {
        return true;
      }

      if (['0', 'false', 'no', 'off'].includes(normalized)) {
        return false;
      }
    }

    return value;
  }, z.boolean());
}

function optionalBooleanFromEnvironment() {
  return z.preprocess((value) => {
    if (value === undefined || value === '') {
      return undefined;
    }

    if (typeof value === 'boolean') {
      return value;
    }

    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      if (['1', 'true', 'yes', 'on'].includes(normalized)) {
        return true;
      }

      if (['0', 'false', 'no', 'off'].includes(normalized)) {
        return false;
      }
    }

    return value;
  }, z.boolean().optional());
}

function positiveMilliseconds(defaultValue: number, maximum: number) {
  return z.preprocess(
    (value) => (value === undefined || value === '' ? defaultValue : value),
    z.coerce.number().int().positive().max(maximum),
  );
}

function optionalPositiveMilliseconds(maximum: number) {
  return z.preprocess(
    (value) => (value === undefined || value === '' ? undefined : value),
    z.coerce.number().int().positive().max(maximum).optional(),
  );
}

function optionalNonNegativeInteger(maximum: number) {
  return z.preprocess(
    (value) => (value === undefined || value === '' ? undefined : value),
    z.coerce.number().int().min(0).max(maximum).optional(),
  );
}

function positiveInteger(defaultValue: number, maximum: number) {
  return z.preprocess(
    (value) => (value === undefined || value === '' ? defaultValue : value),
    z.coerce.number().int().positive().max(maximum),
  );
}

function optionalPositiveInteger(maximum: number) {
  return z.preprocess(
    (value) => (value === undefined || value === '' ? undefined : value),
    z.coerce.number().int().positive().max(maximum).optional(),
  );
}

function optionalEnvironmentString() {
  return z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().trim().min(1).optional(),
  );
}

function normalizeHttpPath(path: string): string {
  const trimmed = path.trim();
  if (trimmed === '/') return trimmed;
  return trimmed.replace(/\/+$/, '') || '/';
}

function commaSeparatedEnvironmentStrings(defaultValue: readonly string[]) {
  return z.preprocess(
    (value) => {
      if (value === undefined || value === '') {
        return [...defaultValue];
      }

      if (typeof value === 'string') {
        return value
          .split(',')
          .map((item) => item.trim())
          .filter((item) => item.length > 0);
      }

      return value;
    },
    z.array(z.string().min(1)),
  );
}

function optionalWordRevealDifficulty() {
  return z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.enum(['standard', 'challenging']).optional(),
  );
}

const environmentSchema = z.object({
  DISCORD_TOKEN: z.string().trim().min(1, 'is required'),
  DISCORD_CLIENT_ID: z.string().trim().regex(/^\d+$/, 'must be a Discord application ID'),
  DISCORD_GUILD_ID: z.string().trim().regex(/^\d+$/, 'must be a Discord guild ID'),
  NODE_ENV: z.enum(ENVIRONMENTS).default('production'),
  LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
  STATE_PATH: z.string().trim().min(1).default('./data/state.json'),
  SHUTDOWN_TIMEOUT_MS: positiveMilliseconds(30000, 120000),
  WORKSHOP_FEED_URL: z
    .string()
    .trim()
    .url()
    .default('https://www.stemmechanics.com.au/workshops/feed'),
  WEBSITE_REQUEST_TIMEOUT_MS: positiveMilliseconds(15000, 120000),
  WORKSHOP_POLL_INTERVAL_MS: positiveMilliseconds(300000, 86400000),
  MINECRAFT_PROFILE_REQUEST_TIMEOUT_MS: positiveMilliseconds(15000, 120000),
  STEMCRAFT_STATUS_URL: z.string().trim().url().default('http://play.stemcraft.com.au:8950/status'),
  STEMCRAFT_STATUS_TOKEN: optionalSecret,
  STEMCRAFT_PLAYER_API_URL: optionalUrl,
  STEMCRAFT_PLAYER_API_TOKEN: optionalSecret,
  STEMCRAFT_REQUEST_TIMEOUT_MS: positiveMilliseconds(5000, 120000),
  STEMCRAFT_SERVER_OFFLINE_ALERT_ENABLED: booleanFromEnvironment(false),
  STEMCRAFT_SERVER_OFFLINE_ALERT_CHANNEL_ID: optionalDiscordId,
  STEMCRAFT_SERVER_OFFLINE_ALERT_THRESHOLD_MS: positiveMilliseconds(300000, 31536000000),
  STEMCRAFT_SERVER_OFFLINE_ALERT_POLL_INTERVAL_MS: positiveMilliseconds(60000, 86400000),
  UPTIME_KUMA_ENABLED: booleanFromEnvironment(false),
  UPTIME_KUMA_STATUS_PAGE_URL: optionalUrl,
  UPTIME_KUMA_POLL_INTERVAL_MS: positiveMilliseconds(60000, 86400000),
  UPTIME_KUMA_REQUEST_TIMEOUT_MS: positiveMilliseconds(10000, 120000),
  DISCORD_UPTIME_STATUS_CHANNEL_ID: optionalDiscordId,
  OPENAI_API_KEY: optionalSecret,
  OPENAI_MODEL: z.string().trim().min(1).default('gpt-6-luna'),
  OPENAI_REASONING_EFFORT: z.string().trim().min(1).default('low'),
  OPENAI_TIMEOUT: positiveInteger(180, 600),
  WORKSHOP_TIME_ZONE: z.string().trim().min(1).default('Australia/Brisbane'),
  WORKSHOP_ANNOUNCEMENTS_ENABLED: booleanFromEnvironment(true),
  WORKSHOP_ANNOUNCEMENT_WINDOW_DAYS: positiveInteger(28, 3650),
  WORKSHOP_ANNOUNCEMENT_DELAY_MINUTES: optionalNonNegativeInteger(1440),
  WORKSHOP_ANNOUNCEMENT_DELAY_MS: optionalPositiveMilliseconds(86400000),
  WORKSHOP_REMINDERS_ENABLED: booleanFromEnvironment(true),
  WORKSHOP_REMINDER_24H_ENABLED: booleanFromEnvironment(true),
  WORKSHOP_REMINDER_1H_ENABLED: booleanFromEnvironment(true),
  WORKSHOP_REMINDER_LOCATIONS: commaSeparatedEnvironmentStrings(['STEMCraft']),
  WORKSHOP_ANNOUNCE_INITIAL_SYNC: booleanFromEnvironment(false),
  STREAMING_NOTIFICATIONS_ENABLED: booleanFromEnvironment(false),
  DISCORD_WORKSHOP_ANNOUNCEMENT_CHANNEL_ID: optionalDiscordId,
  DISCORD_WORKSHOP_REMINDER_CHANNEL_ID: optionalDiscordId,
  DISCORD_STREAMING_NOTIFICATION_CHANNEL_ID: optionalDiscordId,
  COUNTING_CHAIN_ENABLED: booleanFromEnvironment(false),
  COUNTING_CHAIN_CHANNEL_ID: optionalDiscordId,
  COUNTING_CHAIN_INFO_CHANNEL_ID: optionalDiscordId,
  COUNTING_CHAIN_INFO_MESSAGE_ID: optionalDiscordId,
  COUNTING_CHAIN_REVIEW_ENABLED: booleanFromEnvironment(false),
  COUNTING_CHAIN_REVIEW_ROLE_ID: optionalDiscordId,
  COUNTING_CHAIN_MAX_ATTACHMENT_BYTES: positiveInteger(8 * 1024 * 1024, 20 * 1024 * 1024),
  COUNTING_CHAIN_IDLE_NUDGE_MS: positiveMilliseconds(259200000, 31536000000),
  STEM_QUIZ_ENABLED: booleanFromEnvironment(false),
  STEM_QUIZ_CHANNEL_ID: optionalDiscordId,
  STEM_QUIZ_MAX_WRONG_ANSWERS: positiveInteger(5, 50),
  STEM_QUIZ_TARGET_AGE_MIN: positiveInteger(8, 18),
  STEM_QUIZ_TARGET_AGE_MAX: positiveInteger(14, 18),
  STEM_QUIZ_OLDER_AGE_MAX: positiveInteger(18, 100),
  STEM_QUIZ_OLDER_PLAYER_RATE: z.preprocess(
    (value) => (value === undefined || value === '' ? 0.15 : value),
    z.coerce.number().min(0).max(1),
  ),
  STEM_QUIZ_TOPIC: z
    .string()
    .trim()
    .min(1)
    .default(
      'a balanced mix of science, technology, engineering, mathematics, space, nature, robotics and computing',
    ),
  STEM_QUIZ_RETRY_INTERVAL_MS: positiveMilliseconds(300000, 86400000),
  STEM_QUIZ_PAUSE_AFTER_IDLE_ROUNDS: optionalNonNegativeInteger(100),
  STEM_QUIZ_IDLE_TIMEOUT_MS: positiveMilliseconds(259200000, 31536000000),
  STEM_SCRAMBLE_ENABLED: booleanFromEnvironment(false),
  STEM_SCRAMBLE_CHANNEL_ID: optionalDiscordId,
  STEM_SCRAMBLE_RETRY_INTERVAL_MS: positiveMilliseconds(300000, 86400000),
  STEM_SCRAMBLE_IDLE_TIMEOUT_MS: positiveMilliseconds(259200000, 31536000000),
  STEM_SCRAMBLE_TARGET_AGE_MIN: positiveInteger(8, 18),
  STEM_SCRAMBLE_TARGET_AGE_MAX: positiveInteger(14, 18),
  STEM_SCRAMBLE_TOPIC: z
    .string()
    .trim()
    .min(1)
    .default(
      'a balanced mix of science, technology, engineering, mathematics, space, nature, robotics and computing',
    ),
  STEM_WORD_CHAIN_ENABLED: booleanFromEnvironment(false),
  STEM_WORD_CHAIN_CHANNEL_ID: optionalDiscordId,
  STEM_WORD_CHAIN_RETRY_INTERVAL_MS: positiveMilliseconds(300000, 86400000),
  STEM_WORD_CHAIN_IDLE_TIMEOUT_MS: positiveMilliseconds(259200000, 31536000000),
  STEM_MYSTERY_LAB_ENABLED: optionalBooleanFromEnvironment(),
  STEM_MYSTERY_LAB_CHANNEL_ID: optionalDiscordId,
  STEM_MYSTERY_LAB_RETRY_INTERVAL_MS: optionalPositiveMilliseconds(86400000),
  STEM_MYSTERY_LAB_TOPIC: optionalEnvironmentString(),
  STEM_MYSTERY_LAB_DIFFICULTY: optionalWordRevealDifficulty(),
  STEM_MYSTERY_LAB_TARGET_AGE_MIN: optionalPositiveInteger(18),
  STEM_MYSTERY_LAB_TARGET_AGE_MAX: optionalPositiveInteger(18),
  STEM_MYSTERY_LAB_MAX_WRONG_GUESSES: optionalPositiveInteger(50),
  STEM_MYSTERY_LAB_PAUSE_AFTER_IDLE_ROUNDS: optionalNonNegativeInteger(100),
  STEM_MYSTERY_LAB_IDLE_TIMEOUT_MS: optionalPositiveMilliseconds(31536000000),
  STEM_WORD_REVEAL_ENABLED: booleanFromEnvironment(false),
  STEM_WORD_REVEAL_CHANNEL_ID: optionalDiscordId,
  STEM_WORD_REVEAL_RETRY_INTERVAL_MS: positiveMilliseconds(300000, 86400000),
  STEM_WORD_REVEAL_DIFFICULTY: optionalWordRevealDifficulty(),
  STEM_WORD_REVEAL_TOPIC: z.string().trim().min(1).default(DEFAULT_MYSTERY_LAB_TOPIC),
  STEM_WORD_REVEAL_TARGET_AGE_MIN: positiveInteger(8, 18),
  STEM_WORD_REVEAL_TARGET_AGE_MAX: positiveInteger(14, 18),
  STEM_WORD_REVEAL_MAX_WRONG_GUESSES: positiveInteger(8, 50),
  STEM_WORD_REVEAL_IDLE_TIMEOUT_MS: positiveMilliseconds(259200000, 31536000000),
  STEM_CODE_FIX_ENABLED: booleanFromEnvironment(false),
  STEM_CODE_FIX_CHANNEL_ID: optionalDiscordId,
  STEM_CODE_FIX_RETRY_INTERVAL_MS: positiveMilliseconds(300000, 86400000),
  STEM_CODE_FIX_DIFFICULTY: z
    .enum(['beginner', 'intermediate', 'advanced'])
    .default('intermediate'),
  STEM_CODE_FIX_TOPIC: z
    .string()
    .trim()
    .min(1)
    .default('beginner programming, debugging, algorithms, robotics and simple STEM projects'),
  STEM_CODE_FIX_TARGET_AGE_MIN: positiveInteger(8, 18),
  STEM_CODE_FIX_TARGET_AGE_MAX: positiveInteger(14, 18),
  STEM_CODE_FIX_MAX_WRONG_ANSWERS: positiveInteger(5, 50),
  STEM_CODE_FIX_PAUSE_AFTER_IDLE_ROUNDS: optionalNonNegativeInteger(100),
  STEM_CODE_FIX_IDLE_TIMEOUT_MS: positiveMilliseconds(259200000, 31536000000),
  STEM_TICTACTOE_ENABLED: booleanFromEnvironment(false),
  STEM_TICTACTOE_CHANNEL_ID: optionalDiscordId,
  STEM_TICTACTOE_RETRY_INTERVAL_MS: positiveMilliseconds(300000, 86400000),
  STEM_TICTACTOE_IDLE_TIMEOUT_MS: positiveMilliseconds(600000, 31536000000),
  STEM_CONNECT4_ENABLED: booleanFromEnvironment(false),
  STEM_CONNECT4_CHANNEL_ID: optionalDiscordId,
  STEM_CONNECT4_RETRY_INTERVAL_MS: positiveMilliseconds(300000, 86400000),
  STEM_CONNECT4_PAUSE_AFTER_IDLE_ROUNDS: optionalNonNegativeInteger(100),
  STEM_CONNECT4_IDLE_TIMEOUT_MS: positiveMilliseconds(259200000, 31536000000),
  STEM_GLOBAL_CHASE_ENABLED: booleanFromEnvironment(false),
  STEM_GLOBAL_CHASE_CHANNEL_ID: optionalDiscordId,
  STEM_GLOBAL_CHASE_RETRY_INTERVAL_MS: positiveMilliseconds(300000, 86400000),
  STEM_GLOBAL_CHASE_MAX_STRIKES: positiveInteger(3, 10),
  STEM_GLOBAL_CHASE_PAUSE_AFTER_IDLE_ROUNDS: optionalNonNegativeInteger(100),
  STEM_GLOBAL_CHASE_IDLE_TIMEOUT_MS: positiveMilliseconds(259200000, 31536000000),
  STEM_REMINDERS_ENABLED: booleanFromEnvironment(false),
  STEM_REMINDERS_CHANNEL_ID: optionalDiscordId,
  STEM_REMINDERS_CHECK_INTERVAL_MS: positiveMilliseconds(60000, 86400000),
  CHAT_DISCORD_BRIDGE_ENABLED: booleanFromEnvironment(false),
  CHAT_DISCORD_BRIDGE_HOST: z.string().trim().min(1).default('0.0.0.0'),
  CHAT_DISCORD_BRIDGE_PORT: positiveInteger(8080, 65535),
  CHAT_DISCORD_BRIDGE_PATH: z.string().trim().min(1).default('/minecraft/event'),
  CHAT_DISCORD_BRIDGE_BEARER_TOKEN: optionalSecret,
  CHAT_DISCORD_BRIDGE_CHANNEL_ID: optionalDiscordId,
  CHAT_DISCORD_BRIDGE_SERVER_START_CHANNEL_ID: optionalDiscordId,
  CHAT_DISCORD_BRIDGE_SERVER_STOP_CHANNEL_ID: optionalDiscordId,
  CHAT_DISCORD_BRIDGE_SERVER_MESSAGE_CHANNEL_ID: optionalDiscordId,
  CHAT_DISCORD_BRIDGE_STEMCRAFT_URL: optionalUrl,
  CHAT_DISCORD_BRIDGE_MAX_BODY_BYTES: positiveInteger(64 * 1024, 2 * 1024 * 1024),
  CHAT_DISCORD_BRIDGE_ANNOUNCE_COMMANDS: booleanFromEnvironment(false),
  CHAT_DISCORD_BRIDGE_JOIN_DELAY_SECONDS: optionalNonNegativeInteger(3600),
  CHAT_DISCORD_BRIDGE_LEAVE_DELAY_SECONDS: optionalNonNegativeInteger(3600),
  CHAT_DISCORD_BRIDGE_WORLD_PATTERNS: z
    .string()
    .default('')
    .transform((value) =>
      value
        .split(',')
        .map((pattern) => pattern.trim().toLowerCase())
        .filter(Boolean),
    ),
  CHAT_DISCORD_BRIDGE_WORLD_NAMES: z.preprocess(
    (value) => {
      if (value === undefined || value === '') return {};
      if (typeof value !== 'string') return value;
      try {
        return JSON.parse(value) as unknown;
      } catch {
        return value;
      }
    },
    z.record(z.string().trim().min(1).max(128), z.string().trim().min(1).max(120)),
  ),
  STEM_ASK_ENABLED: booleanFromEnvironment(false),
  STEM_ASK_MAX_QUESTION_LENGTH: positiveInteger(500, 2000),
  STEM_ASK_USER_COOLDOWN_SECONDS: positiveInteger(30, 86400),
  STEM_ASK_USER_DAILY_LIMIT: positiveInteger(10, 1000),
  STEM_ASK_GLOBAL_DAILY_LIMIT: positiveInteger(100, 10000),
  STEM_LEVELS_ENABLED: booleanFromEnvironment(false),
  STEM_LEVELS_ANNOUNCEMENT_CHANNEL_ID: optionalDiscordId,
  STEM_LEVELS_MESSAGE_XP: positiveInteger(5, 100),
  STEM_LEVELS_REACTION_XP: positiveInteger(2, 100),
  STEM_LEVELS_GAME_XP: positiveInteger(15, 500),
  STEM_LEVELS_MESSAGE_COOLDOWN_SECONDS: positiveInteger(60, 86400),
  STEM_LEVELS_REACTION_COOLDOWN_SECONDS: positiveInteger(30, 86400),
  STEM_CAKE_DAYS_ENABLED: booleanFromEnvironment(false),
  STEM_CAKE_DAYS_ANNOUNCEMENT_CHANNEL_ID: optionalDiscordId,
  STEM_CAKE_DAYS_CHECK_INTERVAL_MS: positiveMilliseconds(60000, 3600000),
  STEM_CAKE_DAYS_HOUR: z.preprocess(
    (value) => (value === undefined || value === '' ? 8 : value),
    z.coerce.number().int().min(0).max(23),
  ),
});

export type AppEnvironment = (typeof ENVIRONMENTS)[number];
export type LogLevel = (typeof LOG_LEVELS)[number];

export interface AppConfig {
  environment: AppEnvironment;
  logLevel: LogLevel;
  discord: {
    token: string;
    clientId: string;
    guildId: string;
  };
  website: {
    feedUrl: string;
    requestTimeoutMs: number;
  };
  minecraft: {
    profileRequestTimeoutMs: number;
  };
  stemcraft: {
    statusUrl: string;
    requestTimeoutMs: number;
    token?: string;
    playerApiUrl?: string;
    playerApiToken?: string;
  };
  serverStatus: {
    offlineAlertsEnabled: boolean;
    offlineAlertChannelId?: string;
    offlineAlertThresholdMs: number;
    pollIntervalMs: number;
  };
  uptime: {
    enabled: boolean;
    statusPageUrl?: string;
    pollIntervalMs: number;
    requestTimeoutMs: number;
    statusChannelId?: string;
  };
  openai: {
    apiKey?: string;
    model: string;
    reasoningEffort: string;
    timeoutMs: number;
  };
  countingChain: {
    enabled: boolean;
    channelId?: string;
    infoChannelId?: string;
    infoMessageId?: string;
    reviewEnabled: boolean;
    reviewRoleId?: string;
    maxAttachmentBytes: number;
    idleNudgeMs: number;
  };
  quiz: {
    enabled: boolean;
    channelId?: string;
    maxWrongAnswers: number;
    targetAgeMin: number;
    targetAgeMax: number;
    olderAgeMax: number;
    olderPlayerRate: number;
    topic: string;
    retryIntervalMs: number;
    pauseAfterIdleRounds: number;
    idleTimeoutMs: number;
  };
  scramble: {
    enabled: boolean;
    channelId?: string;
    retryIntervalMs: number;
    topic: string;
    targetAgeMin: number;
    targetAgeMax: number;
    idleTimeoutMs: number;
  };
  wordChain: {
    enabled: boolean;
    channelId?: string;
    retryIntervalMs: number;
    idleTimeoutMs: number;
  };
  wordReveal: {
    enabled: boolean;
    channelId?: string;
    retryIntervalMs: number;
    topic: string;
    difficulty: WordRevealDifficulty;
    targetAgeMin: number;
    targetAgeMax: number;
    maxWrongGuesses: number;
    pauseAfterIdleRounds: number;
    idleTimeoutMs: number;
  };
  codeFix: {
    enabled: boolean;
    channelId?: string;
    retryIntervalMs: number;
    difficulty: CodeFixDifficulty;
    topic: string;
    targetAgeMin: number;
    targetAgeMax: number;
    maxWrongAnswers: number;
    pauseAfterIdleRounds: number;
    idleTimeoutMs: number;
  };
  ticTacToe: {
    enabled: boolean;
    channelId?: string;
    retryIntervalMs: number;
    idleTimeoutMs: number;
  };
  connectFour: {
    enabled: boolean;
    channelId?: string;
    retryIntervalMs: number;
    pauseAfterIdleRounds: number;
    idleTimeoutMs: number;
  };
  globalChase: {
    enabled: boolean;
    channelId?: string;
    retryIntervalMs: number;
    maxStrikes: number;
    pauseAfterIdleRounds: number;
    idleTimeoutMs: number;
  };
  reminders: {
    enabled: boolean;
    channelId?: string;
    checkIntervalMs: number;
  };
  ask: {
    enabled: boolean;
    maxQuestionLength: number;
    userCooldownMs: number;
    userDailyLimit: number;
    globalDailyLimit: number;
  };
  chatDiscordBridge: ChatDiscordBridgeConfig;
  levels: {
    enabled: boolean;
    announcementChannelId?: string;
    messageXp: number;
    reactionXp: number;
    gameXp: number;
    messageCooldownMs: number;
    reactionCooldownMs: number;
  };
  cakeDays: {
    enabled: boolean;
    announcementChannelId?: string;
    checkIntervalMs: number;
    hour: number;
  };
  workshops: {
    timeZone: string;
    pollIntervalMs: number;
    announcementsEnabled: boolean;
    announcementWindowMs: number;
    announcementDelayMs: number;
    remindersEnabled: boolean;
    reminder24HoursEnabled: boolean;
    reminder1HourEnabled: boolean;
    reminderLocations: string[];
    announceInitialSync: boolean;
    announcementChannelId?: string;
    reminderChannelId?: string;
  };
  streaming: {
    notificationsEnabled: boolean;
    channelId?: string;
  };
  statePath: string;
  shutdownTimeoutMs: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = environmentSchema.safeParse(env);

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'configuration'} ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const values = result.data;
  const mysteryLab = {
    enabled: values.STEM_MYSTERY_LAB_ENABLED ?? values.STEM_WORD_REVEAL_ENABLED,
    channelId: values.STEM_MYSTERY_LAB_CHANNEL_ID ?? values.STEM_WORD_REVEAL_CHANNEL_ID,
    retryIntervalMs:
      values.STEM_MYSTERY_LAB_RETRY_INTERVAL_MS ?? values.STEM_WORD_REVEAL_RETRY_INTERVAL_MS,
    topic: values.STEM_MYSTERY_LAB_TOPIC ?? values.STEM_WORD_REVEAL_TOPIC,
    difficulty: (values.STEM_MYSTERY_LAB_DIFFICULTY ??
      values.STEM_WORD_REVEAL_DIFFICULTY ??
      'challenging') as WordRevealDifficulty,
    targetAgeMin: values.STEM_MYSTERY_LAB_TARGET_AGE_MIN ?? values.STEM_WORD_REVEAL_TARGET_AGE_MIN,
    targetAgeMax: values.STEM_MYSTERY_LAB_TARGET_AGE_MAX ?? values.STEM_WORD_REVEAL_TARGET_AGE_MAX,
    maxWrongGuesses:
      values.STEM_MYSTERY_LAB_MAX_WRONG_GUESSES ?? values.STEM_WORD_REVEAL_MAX_WRONG_GUESSES,
    idleTimeoutMs:
      values.STEM_MYSTERY_LAB_IDLE_TIMEOUT_MS ?? values.STEM_WORD_REVEAL_IDLE_TIMEOUT_MS,
  };
  const announcementWindowMs = values.WORKSHOP_ANNOUNCEMENT_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const announcementDelayMs =
    values.WORKSHOP_ANNOUNCEMENT_DELAY_MINUTES !== undefined
      ? values.WORKSHOP_ANNOUNCEMENT_DELAY_MINUTES * 60_000
      : (values.WORKSHOP_ANNOUNCEMENT_DELAY_MS ?? 1_800_000);

  if (values.COUNTING_CHAIN_ENABLED && !values.COUNTING_CHAIN_CHANNEL_ID) {
    throw new Error('COUNTING_CHAIN_CHANNEL_ID is required when COUNTING_CHAIN_ENABLED is true');
  }

  if (values.COUNTING_CHAIN_ENABLED && !values.OPENAI_API_KEY) {
    throw new Error('OPENAI_API_KEY is required when COUNTING_CHAIN_ENABLED is true');
  }

  if (values.COUNTING_CHAIN_REVIEW_ENABLED && !values.COUNTING_CHAIN_REVIEW_ROLE_ID) {
    throw new Error(
      'COUNTING_CHAIN_REVIEW_ROLE_ID is required when COUNTING_CHAIN_REVIEW_ENABLED is true',
    );
  }

  if (values.COUNTING_CHAIN_INFO_MESSAGE_ID && !values.COUNTING_CHAIN_INFO_CHANNEL_ID) {
    throw new Error(
      'COUNTING_CHAIN_INFO_CHANNEL_ID is required when COUNTING_CHAIN_INFO_MESSAGE_ID is set',
    );
  }

  if (values.UPTIME_KUMA_ENABLED && !values.UPTIME_KUMA_STATUS_PAGE_URL) {
    throw new Error('UPTIME_KUMA_STATUS_PAGE_URL is required when UPTIME_KUMA_ENABLED is true');
  }

  if (values.UPTIME_KUMA_ENABLED && !values.DISCORD_UPTIME_STATUS_CHANNEL_ID) {
    throw new Error(
      'DISCORD_UPTIME_STATUS_CHANNEL_ID is required when UPTIME_KUMA_ENABLED is true',
    );
  }

  if (
    values.STEMCRAFT_SERVER_OFFLINE_ALERT_ENABLED &&
    !values.STEMCRAFT_SERVER_OFFLINE_ALERT_CHANNEL_ID
  ) {
    throw new Error(
      'STEMCRAFT_SERVER_OFFLINE_ALERT_CHANNEL_ID is required when STEMCRAFT_SERVER_OFFLINE_ALERT_ENABLED is true',
    );
  }

  if (values.STEM_QUIZ_ENABLED && !values.STEM_QUIZ_CHANNEL_ID) {
    throw new Error('STEM_QUIZ_CHANNEL_ID is required when STEM_QUIZ_ENABLED is true');
  }

  if (values.STEM_QUIZ_ENABLED && !values.OPENAI_API_KEY) {
    throw new Error('OPENAI_API_KEY is required when STEM_QUIZ_ENABLED is true');
  }

  if (values.STEM_QUIZ_TARGET_AGE_MIN > values.STEM_QUIZ_TARGET_AGE_MAX) {
    throw new Error('STEM_QUIZ_TARGET_AGE_MIN cannot be greater than STEM_QUIZ_TARGET_AGE_MAX');
  }

  if (values.STEM_QUIZ_TARGET_AGE_MAX > values.STEM_QUIZ_OLDER_AGE_MAX) {
    throw new Error('STEM_QUIZ_TARGET_AGE_MAX cannot be greater than STEM_QUIZ_OLDER_AGE_MAX');
  }

  if (values.STEM_SCRAMBLE_ENABLED && !values.STEM_SCRAMBLE_CHANNEL_ID) {
    throw new Error('STEM_SCRAMBLE_CHANNEL_ID is required when STEM_SCRAMBLE_ENABLED is true');
  }

  if (values.STEM_SCRAMBLE_ENABLED && !values.OPENAI_API_KEY) {
    throw new Error('OPENAI_API_KEY is required when STEM_SCRAMBLE_ENABLED is true');
  }

  if (values.STEM_SCRAMBLE_TARGET_AGE_MIN > values.STEM_SCRAMBLE_TARGET_AGE_MAX) {
    throw new Error(
      'STEM_SCRAMBLE_TARGET_AGE_MIN cannot be greater than STEM_SCRAMBLE_TARGET_AGE_MAX',
    );
  }

  if (values.STEM_WORD_CHAIN_ENABLED && !values.STEM_WORD_CHAIN_CHANNEL_ID) {
    throw new Error('STEM_WORD_CHAIN_CHANNEL_ID is required when STEM_WORD_CHAIN_ENABLED is true');
  }

  if (values.STEM_WORD_CHAIN_ENABLED && !values.OPENAI_API_KEY) {
    throw new Error('OPENAI_API_KEY is required when STEM_WORD_CHAIN_ENABLED is true');
  }

  if (mysteryLab.enabled && !mysteryLab.channelId) {
    throw new Error(
      'STEM_MYSTERY_LAB_CHANNEL_ID is required when STEM_MYSTERY_LAB_ENABLED is true',
    );
  }

  if (mysteryLab.enabled && !values.OPENAI_API_KEY) {
    throw new Error('STEM_MYSTERY_LAB_ENABLED requires OPENAI_API_KEY');
  }

  if (mysteryLab.targetAgeMin > mysteryLab.targetAgeMax) {
    throw new Error(
      'STEM_MYSTERY_LAB_TARGET_AGE_MIN cannot be greater than STEM_MYSTERY_LAB_TARGET_AGE_MAX',
    );
  }

  if (values.STEM_CODE_FIX_ENABLED && !values.STEM_CODE_FIX_CHANNEL_ID) {
    throw new Error('STEM_CODE_FIX_CHANNEL_ID is required when STEM_CODE_FIX_ENABLED is true');
  }

  if (values.STEM_CODE_FIX_ENABLED && !values.OPENAI_API_KEY) {
    throw new Error('OPENAI_API_KEY is required when STEM_CODE_FIX_ENABLED is true');
  }

  if (values.STEM_CODE_FIX_TARGET_AGE_MIN > values.STEM_CODE_FIX_TARGET_AGE_MAX) {
    throw new Error(
      'STEM_CODE_FIX_TARGET_AGE_MIN cannot be greater than STEM_CODE_FIX_TARGET_AGE_MAX',
    );
  }

  if (values.STEM_TICTACTOE_ENABLED && !values.STEM_TICTACTOE_CHANNEL_ID) {
    throw new Error('STEM_TICTACTOE_CHANNEL_ID is required when STEM_TICTACTOE_ENABLED is true');
  }

  if (values.STEM_CONNECT4_ENABLED && !values.STEM_CONNECT4_CHANNEL_ID) {
    throw new Error('STEM_CONNECT4_CHANNEL_ID is required when STEM_CONNECT4_ENABLED is true');
  }

  if (values.STEM_GLOBAL_CHASE_ENABLED && !values.STEM_GLOBAL_CHASE_CHANNEL_ID) {
    throw new Error(
      'STEM_GLOBAL_CHASE_CHANNEL_ID is required when STEM_GLOBAL_CHASE_ENABLED is true',
    );
  }

  if (values.STEM_REMINDERS_ENABLED && !values.STEM_REMINDERS_CHANNEL_ID) {
    throw new Error('STEM_REMINDERS_CHANNEL_ID is required when STEM_REMINDERS_ENABLED is true');
  }

  if (values.STEM_ASK_ENABLED && !values.OPENAI_API_KEY) {
    throw new Error('OPENAI_API_KEY is required when STEM_ASK_ENABLED is true');
  }

  if (values.STEM_CAKE_DAYS_ENABLED && !values.STEM_CAKE_DAYS_ANNOUNCEMENT_CHANNEL_ID) {
    throw new Error(
      'STEM_CAKE_DAYS_ANNOUNCEMENT_CHANNEL_ID is required when STEM_CAKE_DAYS_ENABLED is true',
    );
  }

  if (values.CHAT_DISCORD_BRIDGE_ENABLED && !values.CHAT_DISCORD_BRIDGE_BEARER_TOKEN) {
    throw new Error(
      'CHAT_DISCORD_BRIDGE_BEARER_TOKEN is required when CHAT_DISCORD_BRIDGE_ENABLED is true',
    );
  }

  if (values.CHAT_DISCORD_BRIDGE_ENABLED && !values.CHAT_DISCORD_BRIDGE_CHANNEL_ID) {
    throw new Error(
      'CHAT_DISCORD_BRIDGE_CHANNEL_ID is required when CHAT_DISCORD_BRIDGE_ENABLED is true',
    );
  }

  if (!values.CHAT_DISCORD_BRIDGE_PATH.startsWith('/')) {
    throw new Error('CHAT_DISCORD_BRIDGE_PATH must start with /');
  }

  try {
    new Intl.DateTimeFormat('en-AU', { timeZone: values.WORKSHOP_TIME_ZONE }).format();
  } catch (error: unknown) {
    throw new Error(`Invalid WORKSHOP_TIME_ZONE: ${values.WORKSHOP_TIME_ZONE}`, {
      cause: error,
    });
  }

  return {
    environment: values.NODE_ENV,
    logLevel: values.LOG_LEVEL,
    discord: {
      token: values.DISCORD_TOKEN,
      clientId: values.DISCORD_CLIENT_ID,
      guildId: values.DISCORD_GUILD_ID,
    },
    website: {
      feedUrl: values.WORKSHOP_FEED_URL,
      requestTimeoutMs: values.WEBSITE_REQUEST_TIMEOUT_MS,
    },
    minecraft: {
      profileRequestTimeoutMs: values.MINECRAFT_PROFILE_REQUEST_TIMEOUT_MS,
    },
    stemcraft: {
      statusUrl: values.STEMCRAFT_STATUS_URL,
      requestTimeoutMs: values.STEMCRAFT_REQUEST_TIMEOUT_MS,
      ...(values.STEMCRAFT_STATUS_TOKEN ? { token: values.STEMCRAFT_STATUS_TOKEN } : {}),
      ...(values.STEMCRAFT_PLAYER_API_URL ? { playerApiUrl: values.STEMCRAFT_PLAYER_API_URL } : {}),
      ...(values.STEMCRAFT_PLAYER_API_TOKEN
        ? { playerApiToken: values.STEMCRAFT_PLAYER_API_TOKEN }
        : {}),
    },
    serverStatus: {
      offlineAlertsEnabled: values.STEMCRAFT_SERVER_OFFLINE_ALERT_ENABLED,
      ...(values.STEMCRAFT_SERVER_OFFLINE_ALERT_CHANNEL_ID
        ? { offlineAlertChannelId: values.STEMCRAFT_SERVER_OFFLINE_ALERT_CHANNEL_ID }
        : {}),
      offlineAlertThresholdMs: values.STEMCRAFT_SERVER_OFFLINE_ALERT_THRESHOLD_MS,
      pollIntervalMs: values.STEMCRAFT_SERVER_OFFLINE_ALERT_POLL_INTERVAL_MS,
    },
    uptime: {
      enabled: values.UPTIME_KUMA_ENABLED,
      ...(values.UPTIME_KUMA_STATUS_PAGE_URL
        ? { statusPageUrl: values.UPTIME_KUMA_STATUS_PAGE_URL }
        : {}),
      pollIntervalMs: values.UPTIME_KUMA_POLL_INTERVAL_MS,
      requestTimeoutMs: values.UPTIME_KUMA_REQUEST_TIMEOUT_MS,
      ...(values.DISCORD_UPTIME_STATUS_CHANNEL_ID
        ? { statusChannelId: values.DISCORD_UPTIME_STATUS_CHANNEL_ID }
        : {}),
    },
    openai: {
      ...(values.OPENAI_API_KEY ? { apiKey: values.OPENAI_API_KEY } : {}),
      model: values.OPENAI_MODEL,
      reasoningEffort: values.OPENAI_REASONING_EFFORT,
      timeoutMs: values.OPENAI_TIMEOUT * 1000,
    },
    countingChain: {
      enabled: values.COUNTING_CHAIN_ENABLED,
      ...(values.COUNTING_CHAIN_CHANNEL_ID ? { channelId: values.COUNTING_CHAIN_CHANNEL_ID } : {}),
      ...(values.COUNTING_CHAIN_INFO_CHANNEL_ID
        ? { infoChannelId: values.COUNTING_CHAIN_INFO_CHANNEL_ID }
        : {}),
      ...(values.COUNTING_CHAIN_INFO_MESSAGE_ID
        ? { infoMessageId: values.COUNTING_CHAIN_INFO_MESSAGE_ID }
        : {}),
      reviewEnabled: values.COUNTING_CHAIN_REVIEW_ENABLED,
      ...(values.COUNTING_CHAIN_REVIEW_ROLE_ID
        ? { reviewRoleId: values.COUNTING_CHAIN_REVIEW_ROLE_ID }
        : {}),
      maxAttachmentBytes: values.COUNTING_CHAIN_MAX_ATTACHMENT_BYTES,
      idleNudgeMs: values.COUNTING_CHAIN_IDLE_NUDGE_MS,
    },
    quiz: {
      enabled: values.STEM_QUIZ_ENABLED,
      ...(values.STEM_QUIZ_CHANNEL_ID ? { channelId: values.STEM_QUIZ_CHANNEL_ID } : {}),
      maxWrongAnswers: values.STEM_QUIZ_MAX_WRONG_ANSWERS,
      targetAgeMin: values.STEM_QUIZ_TARGET_AGE_MIN,
      targetAgeMax: values.STEM_QUIZ_TARGET_AGE_MAX,
      olderAgeMax: values.STEM_QUIZ_OLDER_AGE_MAX,
      olderPlayerRate: values.STEM_QUIZ_OLDER_PLAYER_RATE,
      topic: values.STEM_QUIZ_TOPIC,
      retryIntervalMs: values.STEM_QUIZ_RETRY_INTERVAL_MS,
      pauseAfterIdleRounds:
        values.STEM_QUIZ_PAUSE_AFTER_IDLE_ROUNDS ?? DEFAULT_PAUSE_AFTER_IDLE_ROUNDS,
      idleTimeoutMs: values.STEM_QUIZ_IDLE_TIMEOUT_MS,
    },
    scramble: {
      enabled: values.STEM_SCRAMBLE_ENABLED,
      ...(values.STEM_SCRAMBLE_CHANNEL_ID ? { channelId: values.STEM_SCRAMBLE_CHANNEL_ID } : {}),
      retryIntervalMs: values.STEM_SCRAMBLE_RETRY_INTERVAL_MS,
      topic: values.STEM_SCRAMBLE_TOPIC,
      targetAgeMin: values.STEM_SCRAMBLE_TARGET_AGE_MIN,
      targetAgeMax: values.STEM_SCRAMBLE_TARGET_AGE_MAX,
      idleTimeoutMs: values.STEM_SCRAMBLE_IDLE_TIMEOUT_MS,
    },
    wordChain: {
      enabled: values.STEM_WORD_CHAIN_ENABLED,
      ...(values.STEM_WORD_CHAIN_CHANNEL_ID
        ? { channelId: values.STEM_WORD_CHAIN_CHANNEL_ID }
        : {}),
      retryIntervalMs: values.STEM_WORD_CHAIN_RETRY_INTERVAL_MS,
      idleTimeoutMs: values.STEM_WORD_CHAIN_IDLE_TIMEOUT_MS,
    },
    wordReveal: {
      enabled: mysteryLab.enabled,
      ...(mysteryLab.channelId ? { channelId: mysteryLab.channelId } : {}),
      retryIntervalMs: mysteryLab.retryIntervalMs,
      topic: mysteryLab.topic,
      difficulty: mysteryLab.difficulty,
      targetAgeMin: mysteryLab.targetAgeMin,
      targetAgeMax: mysteryLab.targetAgeMax,
      maxWrongGuesses: mysteryLab.maxWrongGuesses,
      pauseAfterIdleRounds:
        values.STEM_MYSTERY_LAB_PAUSE_AFTER_IDLE_ROUNDS ?? DEFAULT_PAUSE_AFTER_IDLE_ROUNDS,
      idleTimeoutMs: mysteryLab.idleTimeoutMs,
    },
    codeFix: {
      enabled: values.STEM_CODE_FIX_ENABLED,
      ...(values.STEM_CODE_FIX_CHANNEL_ID ? { channelId: values.STEM_CODE_FIX_CHANNEL_ID } : {}),
      retryIntervalMs: values.STEM_CODE_FIX_RETRY_INTERVAL_MS,
      difficulty: values.STEM_CODE_FIX_DIFFICULTY,
      topic: values.STEM_CODE_FIX_TOPIC,
      targetAgeMin: values.STEM_CODE_FIX_TARGET_AGE_MIN,
      targetAgeMax: values.STEM_CODE_FIX_TARGET_AGE_MAX,
      maxWrongAnswers: values.STEM_CODE_FIX_MAX_WRONG_ANSWERS,
      pauseAfterIdleRounds:
        values.STEM_CODE_FIX_PAUSE_AFTER_IDLE_ROUNDS ?? DEFAULT_PAUSE_AFTER_IDLE_ROUNDS,
      idleTimeoutMs: values.STEM_CODE_FIX_IDLE_TIMEOUT_MS,
    },
    ticTacToe: {
      enabled: values.STEM_TICTACTOE_ENABLED,
      ...(values.STEM_TICTACTOE_CHANNEL_ID ? { channelId: values.STEM_TICTACTOE_CHANNEL_ID } : {}),
      retryIntervalMs: values.STEM_TICTACTOE_RETRY_INTERVAL_MS,
      idleTimeoutMs: values.STEM_TICTACTOE_IDLE_TIMEOUT_MS,
    },
    connectFour: {
      enabled: values.STEM_CONNECT4_ENABLED,
      ...(values.STEM_CONNECT4_CHANNEL_ID ? { channelId: values.STEM_CONNECT4_CHANNEL_ID } : {}),
      retryIntervalMs: values.STEM_CONNECT4_RETRY_INTERVAL_MS,
      pauseAfterIdleRounds:
        values.STEM_CONNECT4_PAUSE_AFTER_IDLE_ROUNDS ?? DEFAULT_PAUSE_AFTER_IDLE_ROUNDS,
      idleTimeoutMs: values.STEM_CONNECT4_IDLE_TIMEOUT_MS,
    },
    globalChase: {
      enabled: values.STEM_GLOBAL_CHASE_ENABLED,
      ...(values.STEM_GLOBAL_CHASE_CHANNEL_ID
        ? { channelId: values.STEM_GLOBAL_CHASE_CHANNEL_ID }
        : {}),
      retryIntervalMs: values.STEM_GLOBAL_CHASE_RETRY_INTERVAL_MS,
      maxStrikes: values.STEM_GLOBAL_CHASE_MAX_STRIKES,
      pauseAfterIdleRounds:
        values.STEM_GLOBAL_CHASE_PAUSE_AFTER_IDLE_ROUNDS ?? DEFAULT_PAUSE_AFTER_IDLE_ROUNDS,
      idleTimeoutMs: values.STEM_GLOBAL_CHASE_IDLE_TIMEOUT_MS,
    },
    reminders: {
      enabled: values.STEM_REMINDERS_ENABLED,
      ...(values.STEM_REMINDERS_CHANNEL_ID ? { channelId: values.STEM_REMINDERS_CHANNEL_ID } : {}),
      checkIntervalMs: values.STEM_REMINDERS_CHECK_INTERVAL_MS,
    },
    ask: {
      enabled: values.STEM_ASK_ENABLED,
      maxQuestionLength: values.STEM_ASK_MAX_QUESTION_LENGTH,
      userCooldownMs: values.STEM_ASK_USER_COOLDOWN_SECONDS * 1000,
      userDailyLimit: values.STEM_ASK_USER_DAILY_LIMIT,
      globalDailyLimit: values.STEM_ASK_GLOBAL_DAILY_LIMIT,
    },
    chatDiscordBridge: {
      enabled: values.CHAT_DISCORD_BRIDGE_ENABLED,
      host: values.CHAT_DISCORD_BRIDGE_HOST,
      port: values.CHAT_DISCORD_BRIDGE_PORT,
      path: normalizeHttpPath(values.CHAT_DISCORD_BRIDGE_PATH),
      ...(values.CHAT_DISCORD_BRIDGE_BEARER_TOKEN
        ? { bearerToken: values.CHAT_DISCORD_BRIDGE_BEARER_TOKEN }
        : {}),
      ...(values.CHAT_DISCORD_BRIDGE_CHANNEL_ID
        ? { channelId: values.CHAT_DISCORD_BRIDGE_CHANNEL_ID }
        : {}),
      ...(values.CHAT_DISCORD_BRIDGE_SERVER_START_CHANNEL_ID
        ? { serverStartChannelId: values.CHAT_DISCORD_BRIDGE_SERVER_START_CHANNEL_ID }
        : {}),
      ...(values.CHAT_DISCORD_BRIDGE_SERVER_STOP_CHANNEL_ID
        ? { serverStopChannelId: values.CHAT_DISCORD_BRIDGE_SERVER_STOP_CHANNEL_ID }
        : {}),
      ...(values.CHAT_DISCORD_BRIDGE_SERVER_MESSAGE_CHANNEL_ID
        ? { serverMessageChannelId: values.CHAT_DISCORD_BRIDGE_SERVER_MESSAGE_CHANNEL_ID }
        : {}),
      ...(values.CHAT_DISCORD_BRIDGE_STEMCRAFT_URL
        ? { minecraftUrl: values.CHAT_DISCORD_BRIDGE_STEMCRAFT_URL }
        : {}),
      maxBodyBytes: values.CHAT_DISCORD_BRIDGE_MAX_BODY_BYTES,
      announceCommands: values.CHAT_DISCORD_BRIDGE_ANNOUNCE_COMMANDS,
      joinDelaySeconds: values.CHAT_DISCORD_BRIDGE_JOIN_DELAY_SECONDS ?? 30,
      leaveDelaySeconds: values.CHAT_DISCORD_BRIDGE_LEAVE_DELAY_SECONDS ?? 30,
      worldPatterns: values.CHAT_DISCORD_BRIDGE_WORLD_PATTERNS,
      worldNames: Object.fromEntries(
        Object.entries(values.CHAT_DISCORD_BRIDGE_WORLD_NAMES).map(([key, name]) => [
          key.toLowerCase(),
          name,
        ]),
      ),
    },
    levels: {
      enabled: values.STEM_LEVELS_ENABLED,
      ...(values.STEM_LEVELS_ANNOUNCEMENT_CHANNEL_ID
        ? { announcementChannelId: values.STEM_LEVELS_ANNOUNCEMENT_CHANNEL_ID }
        : {}),
      messageXp: values.STEM_LEVELS_MESSAGE_XP,
      reactionXp: values.STEM_LEVELS_REACTION_XP,
      gameXp: values.STEM_LEVELS_GAME_XP,
      messageCooldownMs: values.STEM_LEVELS_MESSAGE_COOLDOWN_SECONDS * 1000,
      reactionCooldownMs: values.STEM_LEVELS_REACTION_COOLDOWN_SECONDS * 1000,
    },
    cakeDays: {
      enabled: values.STEM_CAKE_DAYS_ENABLED,
      ...(values.STEM_CAKE_DAYS_ANNOUNCEMENT_CHANNEL_ID
        ? { announcementChannelId: values.STEM_CAKE_DAYS_ANNOUNCEMENT_CHANNEL_ID }
        : {}),
      checkIntervalMs: values.STEM_CAKE_DAYS_CHECK_INTERVAL_MS,
      hour: values.STEM_CAKE_DAYS_HOUR,
    },
    workshops: {
      timeZone: values.WORKSHOP_TIME_ZONE,
      pollIntervalMs: values.WORKSHOP_POLL_INTERVAL_MS,
      announcementsEnabled: values.WORKSHOP_ANNOUNCEMENTS_ENABLED,
      announcementWindowMs,
      announcementDelayMs,
      remindersEnabled: values.WORKSHOP_REMINDERS_ENABLED,
      reminder24HoursEnabled: values.WORKSHOP_REMINDER_24H_ENABLED,
      reminder1HourEnabled: values.WORKSHOP_REMINDER_1H_ENABLED,
      reminderLocations: values.WORKSHOP_REMINDER_LOCATIONS,
      announceInitialSync: values.WORKSHOP_ANNOUNCE_INITIAL_SYNC,
      ...(values.DISCORD_WORKSHOP_ANNOUNCEMENT_CHANNEL_ID
        ? { announcementChannelId: values.DISCORD_WORKSHOP_ANNOUNCEMENT_CHANNEL_ID }
        : {}),
      ...(values.DISCORD_WORKSHOP_REMINDER_CHANNEL_ID
        ? { reminderChannelId: values.DISCORD_WORKSHOP_REMINDER_CHANNEL_ID }
        : {}),
    },
    streaming: {
      notificationsEnabled: values.STREAMING_NOTIFICATIONS_ENABLED,
      ...(values.DISCORD_STREAMING_NOTIFICATION_CHANNEL_ID
        ? { channelId: values.DISCORD_STREAMING_NOTIFICATION_CHANNEL_ID }
        : {}),
    },
    statePath: values.STATE_PATH,
    shutdownTimeoutMs: values.SHUTDOWN_TIMEOUT_MS,
  };
}
