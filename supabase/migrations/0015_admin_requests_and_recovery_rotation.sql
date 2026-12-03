-- Admin credential requests need service-role table privileges. Recovery rotation
-- already exists in migration 0009; do not replace its established RPC here.
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
alter default privileges in schema public
  grant select, insert, update, delete on tables to service_role;
