// api tarafında ListWorkOrdersQueryDto ile doğrulanmış olarak gelir
export class FindAllWorkOrdersDto {
  page?: number;
  limit?: number;
  search?: string;
  status?: string[];
  priority?: string | string[];
  teamId?: number | number[];
  overdue?: boolean;
  hasLocation?: boolean;
  dueOn?: string;
  completedOn?: string;
  sortBy?: string;
  sortOrder?: string;
}
