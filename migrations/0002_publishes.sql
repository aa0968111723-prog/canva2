create table if not exists publishes (
  id text primary key,
  name text not null,
  payload text not null,
  created_at timestamptz not null default now()
);
