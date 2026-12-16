import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configService } from './config/config.service';
import { HttpExceptionFilter } from './Exception/http-exception.filter';
import { logFailure } from './Shared/Util/in-background';

// Node exits on an unhandled rejection: one failed background job would
// restart the server and stop whatever is playing
process.on('unhandledRejection', (reason) =>
  logFailure('unhandled background job', reason),
);

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalFilters(new HttpExceptionFilter());
  app.getHttpAdapter().getInstance().set('etag', false);
  await app.listen(configService.getPort());
}

bootstrap().catch((error) => {
  // exit, so it's started again: the handler above would keep it running
  // without listening
  logFailure('start', error);
  process.exit(1);
});
