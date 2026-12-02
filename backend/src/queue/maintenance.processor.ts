import { InjectQueue, OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Job, Queue } from 'bullmq';
import { AppConfigService } from '../config/app-config.service';
import { MaintenanceService, SCHEDULES } from './maintenance.service';
import { MAINTENANCE_QUEUE } from './queues';

@Processor(MAINTENANCE_QUEUE, { concurrency: 1 })
export class MaintenanceProcessor extends WorkerHost {
  private readonly logger = new Logger(MaintenanceProcessor.name);

  /** Without a listener, BullMQ's EventEmitter turns a Redis hiccup (or the connection closing at shutdown) into an unhandled error that can crash the process. */
  @OnWorkerEvent('error')
  onError(err: Error) {
    this.logger.warn(`worker error: ${err.message}`);
  }
  constructor(private readonly maintenance: MaintenanceService) {
    super();
  }

  async process(job: Job): Promise<string> {
    const result = await this.maintenance.run(job.name);
    // quiet when there was nothing to do
    if (!/^0 /.test(result)) this.logger.log(`${job.name}: ${result}`);
    return result;
  }
}

/** Registers the repeatable jobs (idempotent upserts, safe on every boot and from every instance). Off under NODE_ENV=test. */
@Injectable()
export class MaintenanceScheduler implements OnModuleInit {
  constructor(@InjectQueue(MAINTENANCE_QUEUE) private readonly queue: Queue, private readonly config: AppConfigService) {}

  async onModuleInit() {
    if (this.config.get('NODE_ENV') === 'test') return;
    for (const s of SCHEDULES) {
      await this.queue.upsertJobScheduler(s.name, s.every ? { every: s.every } : { pattern: s.pattern! }, { name: s.name, opts: { removeOnComplete: 20, removeOnFail: 100 } });
    }
  }
}
