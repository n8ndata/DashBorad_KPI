create table if not exists saved_reports (
  id text primary key,
  name text not null,
  created_at timestamptz not null,
  filters jsonb not null default '{}'::jsonb,
  filter_label text not null default '',
  summary jsonb not null default '{}'::jsonb,
  analytics jsonb,
  meta jsonb not null default '{}'::jsonb,
  file_name text not null,
  file_size bigint not null default 0
);

create index if not exists saved_reports_created_at_idx on saved_reports (created_at desc);
