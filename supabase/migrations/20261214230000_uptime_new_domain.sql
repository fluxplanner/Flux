-- Flux moved to fluxplanner.app: the uptime monitor checks the new addresses.
-- Same body as before; only the two target URLs change.
CREATE OR REPLACE FUNCTION public.flux_uptime_tick()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  t text;
BEGIN
  UPDATE public.flux_uptime_checks c SET
    status = r.status_code,
    ok = NOT coalesce(r.timed_out, false) AND r.error_msg IS NULL AND r.status_code BETWEEN 200 AND 399,
    ms = greatest(0, (extract(epoch FROM r.created - c.checked_at) * 1000)::int),
    error = coalesce(r.error_msg, CASE WHEN r.timed_out THEN 'timed out' END)
  FROM net._http_response r
  WHERE r.id = c.request_id AND c.ok IS NULL;
  UPDATE public.flux_uptime_checks c SET ok = false, error = 'no answer'
    WHERE c.ok IS NULL AND c.checked_at < now() - interval '4 minutes';

  FOREACH t IN ARRAY ARRAY['https://fluxplanner.app/', 'https://fluxplanner.app/suite'] LOOP
    IF (SELECT count(*) FILTER (WHERE NOT x.ok) FROM (
          SELECT c.ok FROM public.flux_uptime_checks c
          WHERE c.target = t AND c.ok IS NOT NULL ORDER BY c.checked_at DESC LIMIT 2) x) = 2 THEN
      PERFORM public.flux_owner_alert('uptime', 'Flux is not answering', t || ' failed twice in a row.', NULL);
    END IF;
    INSERT INTO public.flux_uptime_checks (target, request_id)
    VALUES (t, net.http_get(url := t, timeout_milliseconds := 15000));
  END LOOP;

  DELETE FROM public.flux_uptime_checks WHERE checked_at < now() - interval '30 days';
  DELETE FROM public.error_logs WHERE created_at < now() - interval '30 days'
    AND context->>'via' = 'flux_report_client_error';
END;
$function$;
