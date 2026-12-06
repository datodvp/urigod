-- Milestone 5 security review: the reminder job must never send its bearer
-- secret over plain HTTP. trigger_reminder_job() now refuses a Vault URL that
-- is not https://, except local development hosts (localhost, 127.0.0.1,
-- host.docker.internal). A refused URL logs a warning (visible in the Postgres
-- log / cron.job_run_details) and returns null. Same signature and grants.

create or replace function public.trigger_reminder_job()
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_url    text;
  v_secret text;
begin
  select ds.decrypted_secret into v_url
  from vault.decrypted_secrets ds where ds.name = 'reminder_job_url';

  select ds.decrypted_secret into v_secret
  from vault.decrypted_secrets ds where ds.name = 'reminder_job_secret';

  if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
    return null;
  end if;

  if v_url !~ '^https://'
     and v_url !~ '^http://(localhost|127\.0\.0\.1|host\.docker\.internal)(:[0-9]+)?/' then
    raise warning 'ALERT: reminder_job_url must use https:// (reminders are not triggered)';
    return null;
  end if;

  return net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_secret
    ),
    timeout_milliseconds := 30000
  );
end;
$$;

revoke all on function public.trigger_reminder_job() from public, anon, authenticated, service_role;
