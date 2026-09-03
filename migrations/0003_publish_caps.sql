alter table publishes add column if not exists write_token_hash text;
alter table publishes add column if not exists checkpoints text not null default '[]';
