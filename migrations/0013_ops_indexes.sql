-- Indexes for the operations desk: recent movements, ticket search order, and gate counts.
create index if not exists access_events_recent_idx on access_events (created_at desc);
create index if not exists access_events_kind_idx on access_events (kind, result, created_at desc);
create index if not exists tickets_created_idx on tickets (created_at desc);
create index if not exists tickets_status_exp_idx on tickets (status, expires_at);
