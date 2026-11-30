import { Module } from '@nestjs/common';
import { PostgresSearchProvider } from './postgres-search.provider';
import { SearchHistoryService } from './search-history.service';
import { SearchController } from './search.controller';
import { SEARCH_PROVIDER } from './search.provider';
import { SearchService } from './search.service';
import { SearchTasksService } from './search-tasks.service';

@Module({
  controllers: [SearchController],
  providers: [SearchService, SearchHistoryService, SearchTasksService, PostgresSearchProvider, { provide: SEARCH_PROVIDER, useExisting: PostgresSearchProvider }],
  exports: [SearchService],
})
export class SearchModule {}
