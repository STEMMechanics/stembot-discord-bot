import { timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

import type { APIEmbed, MessageMentionOptions } from 'discord.js';
import { z } from 'zod';

import type { AppLogger } from '../logging/logger.js';
import type { PlayerNotificationService } from '../services/player-notifications.js';
import type { JsonState, StateStore } from '../state/state-store.js';

export interface ChatDiscordBridgeConfig {
  enabled: boolean;
  host: string;
  port: number;
  path: string;
  bearerToken?: string;
  channelId?: string;
  serverStartChannelId?: string;
  serverStopChannelId?: string;
  serverMessageChannelId?: string;
  minecraftUrl?: string;
  maxBodyBytes: number;
  announceCommands?: boolean;
  joinDelaySeconds?: number;
  leaveDelaySeconds?: number;
  worldPatterns?: readonly string[];
  worldNames?: Readonly<Record<string, string>>;
}

export interface DiscordChatMessage {
  messageId: string;
  username: string;
  displayName: string;
  message: string;
}

export interface ChatDiscordBridgeMessage {
  embeds: APIEmbed[];
  allowedMentions: MessageMentionOptions;
}

export interface ChatDiscordBridgePublisher {
  send(channelId: string, message: string | ChatDiscordBridgeMessage): Promise<string>;
}

export interface ChatDiscordBridge {
  start(): Promise<void>;
  stop(): Promise<void>;
  forwardDiscordMessage(message: DiscordChatMessage): Promise<void>;
}

interface ChatDiscordBridgeDependencies {
  config: ChatDiscordBridgeConfig;
  publisher: ChatDiscordBridgePublisher;
  state: StateStore<JsonState>;
  logger: AppLogger;
  playerNotifications?: PlayerNotificationService;
  serverFactory?: typeof createServer;
  fetchImplementation?: typeof fetch;
}

const minecraftPlayerSchema = z.object({
  name: z.string().trim().min(1).max(80),
  uuid: z.string().trim().max(100).optional(),
});
const minecraftEventBase = {
  event_id: z.string().trim().min(1).max(200),
  occurred_at: z.string().trim().max(100).optional(),
  server: z.string().trim().max(100).optional(),
  channel: z.string().trim().max(100).optional(),
};
const minecraftEventDataSchema = z.record(z.string(), z.unknown());

const minecraftEventSchema = z.discriminatedUnion('event', [
  z.object({
    ...minecraftEventBase,
    event: z.literal('minecraft.chat'),
    player: minecraftPlayerSchema,
    message: z.string().trim().min(1).max(1800),
  }),
  z.object({
    ...minecraftEventBase,
    event: z.literal('minecraft.player_join'),
    player: minecraftPlayerSchema,
    data: minecraftEventDataSchema.optional(),
  }),
  z.object({
    ...minecraftEventBase,
    event: z.literal('minecraft.player_quit'),
    player: minecraftPlayerSchema,
    data: minecraftEventDataSchema.optional(),
  }),
  z.object({
    ...minecraftEventBase,
    event: z.literal('minecraft.player_world_change'),
    player: minecraftPlayerSchema,
    data: z.object({
      from_world: z.string().trim().min(1).max(128),
      to_world: z.string().trim().min(1).max(128),
    }),
  }),
  z.object({
    ...minecraftEventBase,
    event: z.literal('minecraft.player_death'),
    player: minecraftPlayerSchema,
    data: minecraftEventDataSchema.optional(),
  }),
  z.object({
    ...minecraftEventBase,
    event: z.literal('minecraft.player_command'),
    player: minecraftPlayerSchema,
    data: z.object({
      command: z.string().trim().min(1).max(1800),
    }),
  }),
  z.object({
    ...minecraftEventBase,
    event: z.literal('minecraft.server_start'),
    data: minecraftEventDataSchema.optional(),
  }),
  z.object({
    ...minecraftEventBase,
    event: z.literal('minecraft.server_stop'),
    data: minecraftEventDataSchema.optional(),
  }),
  z.object({
    ...minecraftEventBase,
    event: z.literal('minecraft.server_message'),
    data: z.object({
      message: z.string().trim().min(1).max(4090),
    }),
  }),
  z.object({
    ...minecraftEventBase,
    event: z.literal('minecraft.minigame_start'),
    data: minecraftEventDataSchema,
  }),
  z.object({
    ...minecraftEventBase,
    event: z.literal('minecraft.minigame_end'),
    data: minecraftEventDataSchema,
  }),
]);

type MinecraftEvent = z.infer<typeof minecraftEventSchema>;
type MinecraftPresenceEvent = Extract<
  MinecraftEvent,
  { event: 'minecraft.player_join' | 'minecraft.player_quit' }
>;
type MinecraftChatEvent = Extract<MinecraftEvent, { event: 'minecraft.chat' }>;
type MinecraftPlayerDeathEvent = Extract<MinecraftEvent, { event: 'minecraft.player_death' }>;
type MinecraftPlayerCommandEvent = Extract<MinecraftEvent, { event: 'minecraft.player_command' }>;
type MinecraftEmbedEvent = Exclude<
  MinecraftEvent,
  MinecraftChatEvent | MinecraftPlayerDeathEvent | MinecraftPlayerCommandEvent
>;

interface ProcessedMinecraftEvent {
  eventId: string;
  recordedAt: number;
}

interface ChatDiscordBridgeState {
  version: 2;
  processedEvents: ProcessedMinecraftEvent[];
}

const PROCESSED_EVENT_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const DISCORD_TO_MINECRAFT_TIMEOUT_MS = 5_000;
const DISCORD_TO_MINECRAFT_MAX_RETRIES = 3;
interface WorldAnnouncementSession {
  lastWorld?: string;
}

export class HttpChatDiscordBridge implements ChatDiscordBridge {
  private readonly serverFactory: typeof createServer;
  private readonly fetchImplementation: typeof fetch;
  private server: Server | undefined;
  private eventPersistenceQueue: Promise<void> = Promise.resolve();
  private minecraftEventQueue: Promise<void> = Promise.resolve();
  private discordMessageQueue: Promise<void> = Promise.resolve();
  private readonly pendingPresence = new Map<
    string,
    { event: MinecraftPresenceEvent['event']; timer: ReturnType<typeof setTimeout> }
  >();

  private readonly worldSessions = new Map<string, Map<string, WorldAnnouncementSession>>();

  public constructor(private readonly dependencies: ChatDiscordBridgeDependencies) {
    this.serverFactory = dependencies.serverFactory ?? createServer;
    this.fetchImplementation = dependencies.fetchImplementation ?? fetch;
  }

  public async start(): Promise<void> {
    if (!this.dependencies.config.enabled || this.server) {
      return;
    }

    const server = this.serverFactory((request, response) => {
      void this.handleRequest(request, response);
    });
    this.server = server;

    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error): void => {
        server.off('listening', onListening);
        this.server = undefined;
        reject(error);
      };
      const onListening = (): void => {
        server.off('error', onError);
        this.dependencies.logger.info(
          {
            host: this.dependencies.config.host,
            port: this.dependencies.config.port,
            path: this.dependencies.config.path,
            channelId: this.dependencies.config.channelId,
          },
          'Minecraft Discord bridge listening',
        );
        resolve();
      };

      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(this.dependencies.config.port, this.dependencies.config.host);
    });
  }

  public async stop(): Promise<void> {
    const server = this.server;
    if (!server) {
      return;
    }

    this.server = undefined;
    for (const { timer } of this.pendingPresence.values()) clearTimeout(timer);
    this.pendingPresence.clear();
    this.worldSessions.clear();
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    this.dependencies.logger.info('Minecraft Discord bridge stopped');
  }

  public forwardDiscordMessage(message: DiscordChatMessage): Promise<void> {
    const next = this.discordMessageQueue
      .catch(() => undefined)
      .then(() => this.postDiscordMessageToMinecraft(message));
    this.discordMessageQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private async postDiscordMessageToMinecraft(message: DiscordChatMessage): Promise<void> {
    const targetUrl = this.dependencies.config.minecraftUrl;
    const bearerToken = this.dependencies.config.bearerToken;
    if (!targetUrl || !bearerToken) {
      throw new Error(
        'STEMCraft chat URL and bearer token are required for Discord chat forwarding',
      );
    }

    const body = JSON.stringify({
      event: 'discord.chat',
      event_id: message.messageId,
      username: message.username,
      displayname: message.displayName,
      message: message.message,
    });

    let lastError: unknown;
    for (let attempt = 0; attempt <= DISCORD_TO_MINECRAFT_MAX_RETRIES; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), DISCORD_TO_MINECRAFT_TIMEOUT_MS);
      let response: Response | undefined;
      let requestError: unknown;
      try {
        response = await this.fetchImplementation(targetUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${bearerToken}`,
            'Content-Type': 'application/json; charset=utf-8',
            'X-Discord-Message-Id': message.messageId,
          },
          body,
          signal: controller.signal,
        });
      } catch (error: unknown) {
        requestError = error;
      } finally {
        clearTimeout(timeout);
      }

      if (requestError !== undefined) {
        lastError = requestError;
        if (attempt === DISCORD_TO_MINECRAFT_MAX_RETRIES) {
          break;
        }
        await retryDelay(attempt);
        continue;
      }

      if (!response) {
        lastError = new Error('STEMCraft chat request returned no response');
        break;
      }

      if (response.ok) {
        this.dependencies.logger.info(
          { messageId: message.messageId, username: message.username },
          'Discord chat forwarded to Minecraft',
        );
        return;
      }

      if (response.status >= 400 && response.status < 500) {
        throw new Error(`STEMCraft chat request was rejected with HTTP ${response.status}`);
      }

      lastError = new Error(`STEMCraft chat request failed with HTTP ${response.status}`);
      if (attempt === DISCORD_TO_MINECRAFT_MAX_RETRIES) {
        break;
      }
      await retryDelay(attempt);
    }

    throw new Error('STEMCraft chat request failed after retries', { cause: lastError });
  }

  private async handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const requestPath = normalizeHttpPath(request.url?.split('?')[0] ?? '');
    const configuredPath = normalizeHttpPath(this.dependencies.config.path);
    if (requestPath !== configuredPath) {
      request.resume();
      writeJson(response, 404, { error: 'not_found' });
      return;
    }

    if (request.method !== 'POST') {
      request.resume();
      response.setHeader('Allow', 'POST');
      writeJson(response, 405, { error: 'method_not_allowed' });
      return;
    }

    if (!hasBearerToken(request.headers.authorization, this.dependencies.config.bearerToken)) {
      request.resume();
      writeJson(response, 401, { error: 'unauthorized' });
      return;
    }

    const contentType = request.headers['content-type'];
    if (
      typeof contentType !== 'string' ||
      !contentType.toLocaleLowerCase().startsWith('application/json')
    ) {
      request.resume();
      writeJson(response, 415, {
        error: 'content_type_must_be_application_json',
      });
      return;
    }

    let body: string;
    try {
      body = await readRequestBody(request, this.dependencies.config.maxBodyBytes);
    } catch (error: unknown) {
      if (error instanceof RequestBodyTooLargeError) {
        writeJson(response, 413, { error: 'request_body_too_large' });
        return;
      }

      this.dependencies.logger.warn({ err: error }, 'Minecraft chat bridge request body failed');
      writeJson(response, 400, { error: 'invalid_request_body' });
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch {
      writeJson(response, 400, { error: 'invalid_json' });
      return;
    }

    const result = minecraftEventSchema.safeParse(parsed);
    if (!result.success) {
      writeJson(response, 400, { error: 'invalid_minecraft_event' });
      return;
    }

    const headerEventId = readHeaderValue(request.headers['x-stemcraft-event-id']);
    if (!headerEventId || headerEventId !== result.data.event_id) {
      writeJson(response, 400, { error: 'event_id_mismatch' });
      return;
    }

    try {
      const duplicate = await this.enqueueEventPersistence(() =>
        this.recordEvent(result.data.event_id),
      );
      if (!duplicate) {
        this.routeMinecraftEvent(result.data);
      }
      writeJson(response, 202, { accepted: true, duplicate });
    } catch (error: unknown) {
      this.dependencies.logger.error(
        { err: error },
        'Minecraft event bridge could not record event',
      );
      writeJson(response, 503, { error: 'event_not_recorded' });
    }
  }

  private async recordEvent(eventId: string): Promise<boolean> {
    const now = Date.now();
    const rootState = await this.dependencies.state.load();
    const state = readBridgeState(rootState.chatDiscordBridge, now);
    const duplicate = state.processedEvents.some((record) => record.eventId === eventId);
    if (!duplicate) {
      state.processedEvents.push({ eventId, recordedAt: now });
    }
    rootState.chatDiscordBridge = state;
    await this.dependencies.state.save(rootState);

    if (duplicate) {
      this.dependencies.logger.info({ eventId }, 'Duplicate Minecraft event ignored');
      return true;
    }

    return false;
  }

  private routeMinecraftEvent(event: MinecraftEvent): void {
    if (!this.server) return;

    if (event.event === 'minecraft.player_command' && !this.dependencies.config.announceCommands) {
      return;
    }

    const serverKey = event.server?.toLowerCase() || '';
    if (event.event === 'minecraft.server_start' || event.event === 'minecraft.server_stop') {
      this.worldSessions.delete(serverKey);
    }

    if (event.event === 'minecraft.player_world_change') {
      const { from_world: from, to_world: to } = event.data;
      if (
        from.toLowerCase() === to.toLowerCase() ||
        !this.dependencies.config.worldPatterns?.some((pattern) => matchesWorld(pattern, to)) ||
        this.pendingPresence.has(presenceKey(event))
      ) {
        return;
      }
      const key = presenceKey(event);
      let sessions = this.worldSessions.get(serverKey);
      if (!sessions) {
        sessions = new Map();
        this.worldSessions.set(serverKey, sessions);
      }
      let session = sessions.get(key);
      if (!session) {
        session = {};
        sessions.set(key, session);
      }
      // Capture the session now. A quit can arrive while a Discord send is in flight.
      this.enqueueMinecraftEvent(event, session);
      return;
    }

    if (event.event === 'minecraft.player_join' || event.event === 'minecraft.player_quit') {
      this.worldSessions.get(serverKey)?.delete(presenceKey(event));
      this.routePresence(event);
      return;
    }

    this.enqueueMinecraftEvent(event);
  }

  private routePresence(event: MinecraftPresenceEvent): void {
    const key = presenceKey(event);
    const pending = this.pendingPresence.get(key);
    if (pending) {
      // The opposite transition cancels both announcements. Another copy of
      // the same transition should not extend the countdown.
      if (pending.event !== event.event) {
        clearTimeout(pending.timer);
        this.pendingPresence.delete(key);
      }
      return;
    }

    const config = this.dependencies.config;
    const seconds =
      event.event === 'minecraft.player_join'
        ? (config.joinDelaySeconds ?? 30)
        : (config.leaveDelaySeconds ?? 30);
    if (seconds === 0) {
      this.enqueueMinecraftEvent(event);
      return;
    }

    const timer = setTimeout(() => {
      if (this.pendingPresence.get(key)?.timer !== timer) return;
      this.pendingPresence.delete(key);
      if (this.server) this.enqueueMinecraftEvent(event);
    }, seconds * 1000);
    this.pendingPresence.set(key, { event: event.event, timer });
  }

  private enqueueMinecraftEvent(
    event: MinecraftEvent,
    worldSession?: WorldAnnouncementSession,
  ): void {
    const next = this.minecraftEventQueue
      .catch(() => undefined)
      .then(() => this.publishEvent(event, worldSession));
    this.minecraftEventQueue = next.then(
      () => undefined,
      () => undefined,
    );
    void next.catch((error: unknown) => {
      this.dependencies.logger.error(
        { err: error, eventId: event.event_id, eventType: event.event },
        'Minecraft event bridge could not publish event to Discord',
      );
    });
  }

  private async publishEvent(
    event: MinecraftEvent,
    worldSession?: WorldAnnouncementSession,
  ): Promise<void> {
    const destination =
      event.event === 'minecraft.player_world_change'
        ? event.data.to_world.toLowerCase()
        : undefined;
    if (destination && worldSession?.lastWorld === destination) return;

    const suppressDiscordAnnouncement =
      (event.event === 'minecraft.player_join' ||
        event.event === 'minecraft.player_quit' ||
        event.event === 'minecraft.player_world_change') &&
      (await this.dependencies.playerNotifications?.isIgnored(event.player.uuid)) === true;

    const message =
      event.event === 'minecraft.chat'
        ? `${event.player.name} » ${event.message}`
        : event.event === 'minecraft.player_death'
          ? `💀 ${getMinecraftDeathMessage(event)}`
          : event.event === 'minecraft.player_command'
            ? `${event.player.name} » \`${event.data.command}\``
            : {
                embeds: [buildMinecraftEventEmbed(event, this.dependencies.config.worldNames)],
                allowedMentions: { parse: [] },
              };
    let messageId: string | undefined;
    if (!suppressDiscordAnnouncement) {
      messageId = await this.dependencies.publisher.send(
        channelForMinecraftEvent(this.dependencies.config, event),
        message,
      );
    }
    if (suppressDiscordAnnouncement) {
      this.dependencies.logger.debug(
        { eventId: event.event_id, eventType: event.event, player: event.player.name },
        'Minecraft player announcement suppressed',
      );
      return;
    }

    if (!messageId) {
      throw new Error('Minecraft Discord announcement was not published');
    }

    if (destination && worldSession) worldSession.lastWorld = destination;

    if (event.event === 'minecraft.chat') {
      this.dependencies.logger.info(
        {
          eventId: event.event_id,
          messageId,
          player: event.player.name,
          messageLength: event.message.length,
        },
        'Minecraft chat event published to Discord',
      );
    } else if (event.event === 'minecraft.player_death') {
      this.dependencies.logger.info(
        {
          eventId: event.event_id,
          messageId,
          player: event.player.name,
          messageLength: asText(event.data?.message)?.length ?? 0,
        },
        'Minecraft death event published to Discord',
      );
    } else if (event.event === 'minecraft.player_command') {
      this.dependencies.logger.info(
        {
          eventId: event.event_id,
          messageId,
          player: event.player.name,
          commandLength: event.data.command.length,
        },
        'Minecraft command event published to Discord',
      );
    } else {
      this.dependencies.logger.info(
        { eventId: event.event_id, eventType: event.event, messageId },
        'Minecraft event embed published to Discord',
      );
    }
  }

  private async enqueueEventPersistence<T>(work: () => Promise<T>): Promise<T> {
    const next = this.eventPersistenceQueue.catch(() => undefined).then(work);
    this.eventPersistenceQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }
}

export type MinecraftServerStatusEmbedKind = 'started' | 'stopped' | 'offline' | 'online';

export function buildMinecraftServerStatusEmbed(kind: MinecraftServerStatusEmbedKind): APIEmbed {
  const started = kind === 'started' || kind === 'online';
  const labels: Record<MinecraftServerStatusEmbedKind, string> = {
    started: 'Server started',
    stopped: 'Server stopped',
    offline: 'Server offline',
    online: 'Server online',
  };

  return {
    color: started ? 0x00ff00 : 0xff0000,
    author: { name: labels[kind] },
  };
}

function presenceKey(
  event:
    MinecraftPresenceEvent | Extract<MinecraftEvent, { event: 'minecraft.player_world_change' }>,
): string {
  const player = event.player.uuid?.toLowerCase() || event.player.name.toLowerCase();
  return JSON.stringify([event.server?.toLowerCase() || '', player]);
}

function matchesWorld(pattern: string, world: string): boolean {
  const value = world.toLowerCase();
  const [first = '', ...rest] = pattern.toLowerCase().split('*');
  if (rest.length === 0) return value === first;
  const last = rest.pop() ?? '';
  if (!value.startsWith(first) || !value.endsWith(last)) return false;
  let offset = first.length;
  for (const part of rest) {
    const next = value.indexOf(part, offset);
    if (next < 0) return false;
    offset = next + part.length;
  }
  return offset <= value.length - last.length;
}

function buildMinecraftEventEmbed(
  event: MinecraftEmbedEvent,
  worldNames?: Readonly<Record<string, string>>,
): APIEmbed {
  const data: Record<string, unknown> = event.data ?? {};

  if (event.event === 'minecraft.player_join' || event.event === 'minecraft.player_quit') {
    const joined = event.event === 'minecraft.player_join';
    return {
      color: joined ? 0x00ff00 : 0xff0000,
      author: {
        name: `${event.player.name} ${joined ? 'joined' : 'left'} the server`,
        icon_url: `https://mc-heads.net/avatar/${encodeURIComponent(event.player.name)}/64.png`,
      },
    };
  }

  if (event.event === 'minecraft.player_world_change') {
    const id = event.data.to_world.toLowerCase();
    const world =
      worldNames && Object.hasOwn(worldNames, id)
        ? worldNames[id]
        : humanize(id.replace(/_the_end$/, '_end'));
    return {
      color: 0x5865f2,
      author: {
        name: `${event.player.name} just teleported to ${world || event.data.to_world}`,
        icon_url: `https://mc-heads.net/avatar/${encodeURIComponent(event.player.name)}/64.png`,
      },
    };
  }

  if (event.event === 'minecraft.server_start' || event.event === 'minecraft.server_stop') {
    const started = event.event === 'minecraft.server_start';
    return buildMinecraftServerStatusEmbed(started ? 'started' : 'stopped');
  }

  if (event.event === 'minecraft.server_message') {
    return {
      color: 0xf59e0b,
      description: `**${escapeDiscordMarkdown(event.data.message)}**`,
    };
  }

  if (event.event === 'minecraft.minigame_start') {
    const minigame = humanize(data.minigame) || 'Minigame';
    const arena = isRecord(data.arena)
      ? firstText(data.arena.name, data.arena.id)
      : asText(data.arena);
    return {
      color: 0x00ff00,
      author: { name: `${minigame} - ${arena || 'Unknown arena'} started` },
    };
  }

  const fields: NonNullable<APIEmbed['fields']> = [];
  let title: string;
  let description: string;
  let color: number;

  switch (event.event) {
    case 'minecraft.minigame_end': {
      const minigame = humanize(data.minigame) || 'Minigame';
      title = `${minigame} ended`;
      description = `A ${minigame} match has ended.`;
      color = 0x5865f2;
      const arena = isRecord(data.arena)
        ? firstText(data.arena.name, data.arena.id)
        : asText(data.arena);
      addEmbedField(fields, 'Arena', arena);
      addEmbedField(fields, 'Status', data.status);
      addEmbedField(fields, 'Players', arrayLength(data.players));
      addEmbedField(fields, 'Spectators', arrayLength(data.spectators));
      addEmbedField(fields, 'Winner', firstText(data.winner, data.winner_team));
      if (Array.isArray(data.winner_players) && data.winner_players.length > 0) {
        addEmbedField(fields, 'Winning players', data.winner_players.length);
      }
      break;
    }
    default:
      return assertNever(event);
  }

  const occurredAt = asText('occurred_at' in event ? event.occurred_at : undefined);
  const timestamp =
    occurredAt && Number.isFinite(Date.parse(occurredAt))
      ? new Date(occurredAt).toISOString()
      : undefined;

  return {
    title,
    description,
    color,
    ...(timestamp ? { timestamp } : {}),
    ...(fields.length > 0 ? { fields } : {}),
  };
}

function channelForMinecraftEvent(config: ChatDiscordBridgeConfig, event: MinecraftEvent): string {
  if (event.event === 'minecraft.server_start') {
    return config.serverStartChannelId ?? config.channelId!;
  }

  if (event.event === 'minecraft.server_stop') {
    return config.serverStopChannelId ?? config.channelId!;
  }

  if (event.event === 'minecraft.server_message') {
    return config.serverMessageChannelId ?? config.channelId!;
  }

  return config.channelId!;
}

function getMinecraftDeathMessage(event: MinecraftPlayerDeathEvent): string {
  return asText(event.data?.message) || `${event.player.name} died`;
}

function addEmbedField(
  fields: NonNullable<APIEmbed['fields']>,
  name: string,
  value: unknown,
): void {
  const text = asText(value);
  if (!text) return;
  fields.push({ name, value: text.slice(0, 1024), inline: true });
}

function asText(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() || undefined;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return String(value);
  return undefined;
}

function escapeDiscordMarkdown(value: string): string {
  return value.replace(/[\\*_~`>|]/g, '\\$&').slice(0, 4090);
}

function firstText(...values: unknown[]): string | undefined {
  for (const value of values) {
    const text = asText(value);
    if (text) return text;
  }
  return undefined;
}

function humanize(value: unknown): string | undefined {
  const text = asText(value);
  if (!text) return undefined;
  return text
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((part) => part[0]!.toLocaleUpperCase() + part.slice(1))
    .join(' ');
}

function arrayLength(value: unknown): number | undefined {
  return Array.isArray(value) ? value.length : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertNever(value: never): never {
  throw new Error(`Unhandled Minecraft event: ${JSON.stringify(value)}`);
}

export function createDiscordChatMessage(input: {
  messageId: string;
  username: string;
  displayName: string;
  content: string;
  authorIsBot?: boolean;
  isWebhook?: boolean;
}): DiscordChatMessage | undefined {
  if (input.authorIsBot || input.isWebhook) {
    return undefined;
  }

  const message = input.content.trim();
  if (!message) {
    return undefined;
  }

  const username = input.username.trim();
  const displayName = input.displayName.trim() || username;
  if (!username || !displayName) {
    return undefined;
  }

  return {
    messageId: input.messageId,
    username,
    displayName,
    message,
  };
}

async function retryDelay(attempt: number): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, Math.min(5_000, 250 * 2 ** attempt));
  });
}

export function createChatDiscordBridge(
  dependencies: ChatDiscordBridgeDependencies,
): ChatDiscordBridge {
  return new HttpChatDiscordBridge(dependencies);
}

export class RequestBodyTooLargeError extends Error {
  public constructor() {
    super('Request body is too large');
    this.name = 'RequestBodyTooLargeError';
  }
}

function readRequestBody(request: IncomingMessage, maxBytes: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let byteLength = 0;
    let settled = false;

    const fail = (error: Error): void => {
      if (!settled) {
        settled = true;
        reject(error);
      }
    };

    request.on('data', (chunk: Buffer | string) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      byteLength += buffer.length;
      if (byteLength > maxBytes) {
        request.resume();
        fail(new RequestBodyTooLargeError());
        return;
      }

      chunks.push(buffer);
    });
    request.on('end', () => {
      if (!settled) {
        settled = true;
        resolve(Buffer.concat(chunks).toString('utf8'));
      }
    });
    request.on('error', (error) => fail(error));
  });
}

function hasBearerToken(
  value: string | string[] | undefined,
  expected: string | undefined,
): boolean {
  if (!expected || typeof value !== 'string' || !value.startsWith('Bearer ')) {
    return false;
  }

  const actual = Buffer.from(value.slice('Bearer '.length), 'utf8');
  const required = Buffer.from(expected, 'utf8');
  return actual.length === required.length && timingSafeEqual(actual, required);
}

function readHeaderValue(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' ? value.trim() || undefined : undefined;
}

function writeJson(response: ServerResponse, statusCode: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  response.statusCode = statusCode;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Content-Length', Buffer.byteLength(body));
  response.end(body);
}

function normalizeHttpPath(path: string): string {
  const trimmed = path.trim();
  if (trimmed === '/') return trimmed;
  return trimmed.replace(/\/+$/, '') || '/';
}

function readBridgeState(value: unknown, now: number): ChatDiscordBridgeState {
  if (isRecord(value) && value.version === 2 && Array.isArray(value.processedEvents)) {
    return {
      version: 2,
      processedEvents: normalizeProcessedEvents(value.processedEvents, now),
    };
  }

  if (isRecord(value) && value.version === 1 && Array.isArray(value.processedEventIds)) {
    return {
      version: 2,
      processedEvents: normalizeProcessedEvents(
        value.processedEventIds.map((eventId) => ({ eventId, recordedAt: now })),
        now,
      ),
    };
  }

  return { version: 2, processedEvents: [] };
}

function normalizeProcessedEvents(value: unknown[], now: number): ProcessedMinecraftEvent[] {
  const earliestRetainedAt = now - PROCESSED_EVENT_RETENTION_MS;
  const seen = new Set<string>();
  const processedEvents: ProcessedMinecraftEvent[] = [];

  for (const candidate of value) {
    if (!isRecord(candidate)) {
      continue;
    }

    const eventId = typeof candidate.eventId === 'string' ? candidate.eventId.trim() : '';
    const recordedAt = candidate.recordedAt;
    if (
      !eventId ||
      seen.has(eventId) ||
      typeof recordedAt !== 'number' ||
      !Number.isFinite(recordedAt) ||
      recordedAt < earliestRetainedAt
    ) {
      continue;
    }

    seen.add(eventId);
    processedEvents.push({ eventId, recordedAt });
  }

  return processedEvents;
}
