-- Actual in-place CREATE OR REPLACE against the pre-upgrade functions, not a fresh schema.
do $$
declare r jsonb;
begin
 if (select pronargdefaults from pg_proc where oid='public.rpc_hoc_sinh_receive_submission(text,uuid,uuid,text,jsonb,timestamptz,bigint)'::regprocedure) is distinct from 2::smallint then raise exception 'legacy defaults lost'; end if;
 if not has_function_privilege('service_role','public.rpc_grade_submission(uuid)','EXECUTE') or has_function_privilege('anon','public.rpc_grade_submission(uuid)','EXECUTE') then raise exception 'grade grants drift'; end if;
 if not has_function_privilege('anon','public.rpc_hoc_sinh_receive_submission(text,uuid,uuid,text,jsonb,timestamptz,bigint)','EXECUTE') then raise exception 'legacy grant lost'; end if;
 if (select count(*) from public.fixture_upgrade_expected) <> 1 then raise exception 'baseline seed missing'; end if;
 if not exists(select 1 from public.fixture_upgrade_expected e join public.exam_submissions es on es.id=e.id join public.ket_qua kq on kq.id=e.result_id where es.attempt_id=e.attempt_id and es.raw_answers=e.raw_answers and es.received_at=e.received_at and es.status=e.status and es.score=e.score and kq.diem=e.diem and kq.chi_tiet=e.chi_tiet) then raise exception 'prior receipt or score changed'; end if;
 r:=public.rpc_hoc_sinh_receive_submission('fixture-student-a','50000000-0000-4000-8000-000000000090','40000000-0000-4000-8000-000000000090','101','[{"chon":"A"}]',now(),900);
 if r->>'status' is distinct from 'received' or r->>'submission_id' is distinct from (select id::text from public.fixture_upgrade_expected) then raise exception 'existing receipt not idempotent'; end if;
 r:=public.rpc_hoc_sinh_receive_submission('fixture-student-a','50000000-0000-4000-8000-000000000091','40000000-0000-4000-8000-000000000090','101','[]');
 if r->>'code' is distinct from 'room_attempt_changed' then raise exception 'five-argument compatibility or generation check'; end if;
 r:=public.rpc_hoc_sinh_receive_submission('fixture-student-a','50000000-0000-4000-8000-000000000091','40000000-0000-4000-8000-000000000090','101','[]',now());
 if r->>'code' is distinct from 'room_attempt_changed' then raise exception 'six-argument compatibility or generation check'; end if;
end $$;
-- Remove fixture-only second room rows before general assertions; never applied to live DB.
delete from public.ket_qua where phong_id='40000000-0000-4000-8000-000000000090';
delete from public.exam_submissions where phong_id='40000000-0000-4000-8000-000000000090';
select 'EXAM_RUNTIME_091_UPGRADE_PASS';
