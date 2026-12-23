import { Global, Injectable, Module } from '@nestjs/common';
import {
  InMemoryMailTransport,
  LogMailTransport,
  MailModule,
  SmtpTransport,
  type MailTransport,
} from '@nestjs/mail';
import { AppConfig } from '../../common/config/app-config.module.js';

/**
 * Chooses the transport from `MAIL_TRANSPORT`: `log` prints mail in development (links included,
 * so a reset link can be followed locally), `memory` keeps it for tests, `smtp` sends it. The
 * hosted provider is still open (Q-10); any SMTP relay works.
 */
@Injectable()
export class MailTransportHolder {
  readonly transport: MailTransport;

  constructor(config: AppConfig) {
    const { env } = config;
    this.transport =
      env.MAIL_TRANSPORT === 'smtp'
        ? new SmtpTransport({ url: env.MAIL_SMTP_URL! })
        : env.MAIL_TRANSPORT === 'memory'
          ? new InMemoryMailTransport()
          : new LogMailTransport();
  }
}

@Global()
@Module({
  providers: [MailTransportHolder],
  exports: [MailTransportHolder],
})
class MailTransportModule {}

@Module({
  imports: [
    MailTransportModule,
    MailModule.forRootAsync({
      imports: [MailTransportModule],
      inject: [MailTransportHolder, AppConfig],
      useFactory: (holder: MailTransportHolder, config: AppConfig) => ({
        transport: holder.transport,
        from: config.env.MAIL_FROM,
      }),
    }),
  ],
})
export class AppMailModule {}
