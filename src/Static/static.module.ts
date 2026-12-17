import { Module } from '@nestjs/common';
import { ServeStaticModule } from '@nestjs/serve-static';
import { StaticController } from './static.controller';
import { StaticService } from './static.service';
import { configService } from '../config/config.service';

@Module({
  imports: [
    ServeStaticModule.forRoot({
      rootPath: configService.getPaths().getStaticFolder(),
    }),
  ],
  controllers: [StaticController],
  providers: [StaticService],
})
export class StaticModule {}
