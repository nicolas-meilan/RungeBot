import { BadRequestException, HttpException, PipeTransform } from '@nestjs/common';
import { AccountError } from '@runge-bot/core/domain/accounts';
import { ChatCommandError } from '@runge-bot/core/domain/commands';
import { ChatEventError } from '@runge-bot/core/domain/events';
import { isGiveawayError } from '@runge-bot/core/domain/giveaway';
import { isMusicError } from '@runge-bot/core/domain/music';
import { ChatReactionError } from '@runge-bot/core/domain/reactions';
import { ChatTimerError } from '@runge-bot/core/domain/timers';
import type { ZodType } from 'zod';

/** Validates a request body with a contract schema: 400 with the first problem. */
export class ZodBody<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    const [issue] = result.error.issues;
    const where = issue.path.length ? `${issue.path.join('.')}: ` : '';
    throw new BadRequestException(`${where}${issue.message}`);
  }
}

const isUserFacing = (error: unknown): error is Error => (
  error instanceof ChatCommandError || error instanceof ChatEventError || error instanceof ChatTimerError
  || error instanceof ChatReactionError
  || error instanceof AccountError
  || isMusicError(error)
  || isGiveawayError(error)
);

/**
 * Runs a use case and answers its user-facing errors with 400 and their message. With
 * `validation`, any Error is one (the setting, variable, and export validators throw plain errors).
 */
export const runUseCase = async <T>(work: () => T | Promise<T>, { validation = false } = {}): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    if (error instanceof HttpException) throw error;
    if (isUserFacing(error) || (validation && error instanceof Error)) throw new BadRequestException(error.message);
    throw error;
  }
};
