import { Controller, Get } from '@nestjs/common';
import { getAppVersion } from '@runge-bot/config/appVersion';
import type { Health } from '@runge-bot/contracts/session';

@Controller('health')
export class HealthController {
  @Get()
  health(): Health {
    return { status: 'ok', version: getAppVersion() };
  }
}
