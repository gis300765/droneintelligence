alter table public.workspace_upload_ledger add column filename text
  check (filename is null or char_length(filename) between 1 and 180);
grant update (filename) on public.workspace_upload_ledger to service_role;
