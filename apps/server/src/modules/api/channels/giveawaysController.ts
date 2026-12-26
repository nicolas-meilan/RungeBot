import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, UseGuards } from '@nestjs/common';
import {
  giveawayActionSchema, giveawayInputSchema, giveawayTestSchema,
  type BattleList, type Giveaway as GiveawayAnswer, type GiveawayAction, type GiveawayInput, type GiveawayPerson, type GiveawayState, type GiveawayTest,
} from '@runge-bot/contracts/giveaway';
import type { UserRole } from '@runge-bot/core/actions/userRoles';
import { GiveawayError, type Giveaway, type GiveawayBattle, type GiveawayEntry } from '@runge-bot/core/domain/giveaway';
import type { Services } from '@runge-bot/core/useCases/index';
import { BattleCatalog } from '../../../services/battleCatalog';
import { BotEventsServer } from '../../../services/botEvents';
import { GiveawayStage } from '../../../services/giveawayStage';
import { SERVICES } from '../../tokens';
import type { AuthorizedPanelChannel as PanelChannel } from '../panelAccess';
import { CurrentChannel, PanelGuard } from '../panelGuard';
import { runUseCase, ZodBody } from './validation';

/** The people the panel lists: the rest are only counted. */
const LISTED_PEOPLE = 200;

const toPerson = ({ id, name, color, avatarUrl }: GiveawayEntry): GiveawayPerson => ({ id, name, color, avatar: avatarUrl });

/** The giveaways of a channel, for its broadcaster and its moderators. */
@Controller('api/channels/:channelId/giveaways')
@UseGuards(PanelGuard)
export class GiveawaysController {
  constructor(
    @Inject(SERVICES) private readonly services: Services,
    @Inject(GiveawayStage) private readonly stage: GiveawayStage,
    @Inject(BattleCatalog) private readonly catalog: BattleCatalog,
    @Inject(BotEventsServer) private readonly overlays: BotEventsServer,
  ) {}

  @Get()
  async state(@CurrentChannel() { databaseId }: PanelChannel): Promise<GiveawayState> {
    const { giveaways } = this.services;
    const [current, past, last, streamer] = await Promise.all([
      giveaways.getCurrent(databaseId), giveaways.getPast(databaseId), giveaways.getLastSettings(databaseId), this.stage.getStreamer(databaseId),
    ]);
    return {
      current: current ? await this.toAnswer(databaseId, current) : null,
      past,
      last: last ? {
        command: last.command, allowedRoles: last.allowedRoles, language: last.language, battleId: last.battle?.id ?? null, crySeconds: last.crySeconds,
        durationSeconds: last.durationSeconds,
      } : null,
      overlayConnected: this.overlays.getConnections(databaseId).alerts,
      ...(streamer ? { streamer } : {}),
    };
  }

  @Get('battles')
  battles(): Promise<BattleList> {
    return this.catalog.list();
  }

  @Post()
  @HttpCode(204)
  async open(@CurrentChannel() { databaseId }: PanelChannel, @Body(new ZodBody(giveawayInputSchema)) { battleId, allowedRoles, ...input }: GiveawayInput): Promise<void> {
    await runUseCase(async () => this.services.giveaways.open(databaseId, {
      ...input, allowedRoles: allowedRoles as UserRole[], battle: battleId === null ? null : await this.findBattle(battleId),
    }));
  }

  @Post('current')
  @HttpCode(204)
  async act(@CurrentChannel() { databaseId }: PanelChannel, @Body(new ZodBody(giveawayActionSchema)) body: GiveawayAction): Promise<void> {
    const { giveaways } = this.services;
    await runUseCase(async () => {
      switch (body.action) {
      case 'close': return giveaways.setOpen(databaseId, false);
      case 'reopen': return giveaways.setOpen(databaseId, true);
      case 'fight': case 'rematch': return giveaways.fight(databaseId);
      case 'win': return giveaways.decide(databaseId, true);
      case 'lose': return giveaways.decide(databaseId, false);
      case 'finish': return giveaways.finish(databaseId);
      case 'cancel': return this.stage.cancelled(databaseId, await giveaways.cancel(databaseId));
      case 'again': await giveaways.again(databaseId, body.prize);
      }
    });
  }

  @Delete('current/people/:entryId')
  @HttpCode(204)
  async removePerson(@CurrentChannel() { databaseId }: PanelChannel, @Param('entryId') entryId: string): Promise<void> {
    const id = Number(entryId);
    if (!Number.isSafeInteger(id) || id < 1) throw new BadRequestException('Invalid person ID.');
    const { giveaway, name } = await runUseCase(() => this.services.giveaways.removePerson(databaseId, id));
    this.stage.removed(databaseId, giveaway, name);
  }

  @Post('test')
  @HttpCode(204)
  async test(@CurrentChannel() { databaseId }: PanelChannel, @Body(new ZodBody(giveawayTestSchema)) { battleId, language }: GiveawayTest): Promise<void> {
    await runUseCase(async () => {
      // It would take the place of the real one.
      if (await this.services.giveaways.getCurrent(databaseId)) throw new GiveawayError('Another giveaway goes on. Finish it first.');
      await this.stage.test(databaseId, (await this.findBattle(battleId)).url, language);
    });
  }

  private async findBattle(id: string): Promise<GiveawayBattle> {
    const battle = await this.catalog.find(id);
    if (!battle) throw new GiveawayError('That battle is no longer available. Choose another.');
    return { id: battle.id, url: battle.url };
  }

  private async toAnswer(channelId: number, giveaway: Giveaway): Promise<GiveawayAnswer> {
    const { giveaways } = this.services;
    const { id, prize, command, allowedRoles, language, battle, crySeconds, durationSeconds, phase, phaseAt, finalist, cry } = giveaway;
    const [count, people, stage] = await Promise.all([
      giveaways.countPeople(giveaway), giveaways.getLastPeople(giveaway, LISTED_PEOPLE), this.stage.getStage(channelId, giveaway),
    ]);
    return {
      id, prize, command, allowedRoles, language, battleId: battle?.id ?? null, crySeconds, durationSeconds, phase, count,
      people: people.map(toPerson),
      // Until the fight is over nobody is told who is left.
      finalist: finalist && ['cry', 'won', 'lost'].includes(phase) ? toPerson(finalist) : null,
      cry,
      secondsLeft: phase === 'cry' ? Math.max(0, crySeconds - (Date.now() - phaseAt) / 1000) : null,
      stage,
    };
  }
}
