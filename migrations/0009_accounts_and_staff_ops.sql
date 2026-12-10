-- Public individual and company accounts; bulk orders; ticket ownership.
alter table orders add column if not exists quantity int not null default 1;
alter table orders add column if not exists bulk_id text;

create table if not exists public_accounts (
  user_id text primary key,
  kind text not null default 'individual' check (kind in ('individual', 'company')),
  phone text unique,
  company_id text references companies(id),
  status text not null default 'active',
  email_verified boolean not null default false,
  phone_verified boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists orders_user_id_idx on orders (user_id);
create index if not exists orders_bulk_id_idx on orders (bulk_id);
create index if not exists tickets_phone_idx on tickets (phone);
