create role supabase_auth_admin nologin;
create table auth.sessions(id uuid primary key,user_id uuid, user_agent text);
create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('session_id',current_setting('request.jwt.claim.session_id',true))$$;
