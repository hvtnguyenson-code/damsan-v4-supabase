\set ON_ERROR_STOP on
do $$
declare
 r constant uuid:='40000000-0000-4000-8000-000000000001';
 a constant uuid:='10000000-0000-4000-8000-000000000001';
 b constant uuid:='10000000-0000-4000-8000-000000000002';
 sch constant uuid:='30000000-0000-4000-8000-000000000001';
 att constant uuid:='50000000-0000-4000-8000-000000000001';
 att2 constant uuid:='50000000-0000-4000-8000-000000000002';
 att3 constant uuid:='50000000-0000-4000-8000-000000000003';
 result jsonb; sub uuid;
begin
 if has_table_privilege('anon','public.exam_attempt_violations_091','SELECT') or has_table_privilege('authenticated','public.exam_attempt_violations_091','INSERT') then raise exception 'direct table privilege'; end if;
 if has_function_privilege('anon','public.rpc_grade_submission(uuid)','EXECUTE') then raise exception 'grading helper exposed'; end if;
 if public.rpc_hoc_sinh_record_violation_091('bad',r,1000,0,1)->>'code' IS DISTINCT FROM 'invalid_session' then raise exception 'invalid token'; end if;
 if public.rpc_hoc_sinh_record_violation_091('fixture-student-other',r,1000,0,1)->>'code' IS DISTINCT FROM 'room_forbidden' then raise exception 'cross school'; end if;
 if public.rpc_hoc_sinh_record_violation_091('fixture-student-class',r,1000,0,1)->>'code' IS DISTINCT FROM 'room_forbidden' then raise exception 'cross class'; end if;
 if public.rpc_hoc_sinh_record_violation_091('fixture-student-a',r,999,0,1)->>'code' IS DISTINCT FROM 'room_attempt_changed' then raise exception 'stale room'; end if;
 if public.rpc_hoc_sinh_record_violation_091('fixture-student-a',r,1000,0,2)->>'status' IS DISTINCT FROM 'success' then raise exception 'pre-result violation'; end if;
 perform public.rpc_hoc_sinh_record_violation_091('fixture-student-a',r,1000,0,1);
 if (select violation_count from public.exam_attempt_violations_091 where hs_id=a) IS DISTINCT FROM 2 then raise exception 'monotonic count'; end if;
 if exists(select 1 from public.ket_qua where hs_id=a) then raise exception 'fake result'; end if;
 result:=public.rpc_lay_ket_qua_phong_gv('fixture-staff',r);
 if jsonb_array_length(result->'results') IS DISTINCT FROM 0 or jsonb_array_length(result->'violations') IS DISTINCT FROM 1 then raise exception 'staff pre-result evidence'; end if;
 if public.rpc_lay_ket_qua_phong_gv('fixture-staff-other',r)->>'status' IS DISTINCT FROM 'error' then raise exception 'cross school staff'; end if;
 result:=public.rpc_hoc_sinh_receive_submission_091('fixture-student-a',att,r,'101','[{"chon":"A"}]',now(),1000,0,88);
 if result->>'status' IS DISTINCT FROM 'received' then raise exception 'receipt failed: %',result; end if;
 sub:=(result->>'submission_id')::uuid;
 if public.rpc_hoc_sinh_receive_submission_091('fixture-student-a',att,r,'101','[{"chon":"A"}]',now(),1000,0,88)->>'submission_id' IS DISTINCT FROM sub::text then raise exception 'idempotency'; end if;
 if public.rpc_hoc_sinh_receive_submission('fixture-student-a',att2,r,'101','[{"chon":"B"}]',now(),1000,0)->>'code' IS DISTINCT FROM 'submission_conflict' then raise exception 'different-attempt false receipt'; end if;
 result:=public.rpc_grade_submission(sub);
 if result->>'status' IS DISTINCT FROM 'graded' then raise exception 'grade failed: %, details %',result,(select grading_error from public.exam_submissions where id=sub); end if;
 if (select so_lan_vi_pham from public.ket_qua where hs_id=a and phong_id=r) IS DISTINCT FROM 88 then raise exception 'violation lost on grade'; end if;
 if (select diem from public.ket_qua where hs_id=a and phong_id=r) is null then raise exception 'missing grade'; end if;
 if public.rpc_hoc_sinh_receive_submission('fixture-student-b',att3,r,'101','[{"chon":"A"}]',now(),1000)->>'status' IS DISTINCT FROM 'received' then raise exception 'legacy initial attempt'; end if;
 if public.rpc_reset_students_in_room('fixture-staff','GV1',sch,r,array[a])->>'status' IS DISTINCT FROM 'success' then raise exception 'targeted reset'; end if;
 if exists(select 1 from public.exam_submissions where hs_id=a) or not exists(select 1 from public.exam_submissions where hs_id=b) then raise exception 'reset scope'; end if;
 if public.rpc_hoc_sinh_receive_submission('fixture-student-a',att,r,'101','[{"chon":"A"}]',now(),1000)->>'code' IS DISTINCT FROM 'student_attempt_changed' then raise exception 'legacy bypass'; end if;
 if public.rpc_hoc_sinh_record_violation_091('fixture-student-a',r,1000,0,88)->>'code' IS DISTINCT FROM 'student_attempt_changed' then raise exception 'stale violation'; end if;
 if jsonb_array_length(public.rpc_lay_ket_qua_phong_gv('fixture-staff',r)->'violations') IS DISTINCT FROM 0 then raise exception 'stale evidence displayed'; end if;
 result:=public.rpc_hoc_sinh_room_info('fixture-student-a','FIXTURE');
 if (result->'room'->>'student_reset_version')::bigint IS DISTINCT FROM 1 or coalesce((result->'room'->>'server_now_ms')::bigint,0)<=0 or result->'room'->>'violation_protocol' IS DISTINCT FROM '91' then raise exception 'protocol or server time'; end if;
 if public.rpc_hoc_sinh_receive_submission_091('fixture-student-a',att2,r,'101','[{"chon":"B"}]',now(),1000,1,1)->>'status' IS DISTINCT FROM 'received' then raise exception 'new generation'; end if;
 if public.rpc_hoc_sinh_receive_submission_091('fixture-student-a',att,r,'101','[{"chon":"A"}]',now(),1000,1,88)->>'code' IS DISTINCT FROM 'submission_conflict' then raise exception 'second-device receipt'; end if;
 if (select violation_count from public.exam_attempt_violations_091 where hs_id=a and reset_version=1) IS DISTINCT FROM 1 then raise exception 'conflicting receipt mutated violation count'; end if;
end $$;
set role anon;
do $$ begin
 if public.rpc_hoc_sinh_record_violation_091('fixture-student-b','40000000-0000-4000-8000-000000000001',1000,0,1)->>'status' IS DISTINCT FROM 'success' then raise exception 'authorized RPC as anon'; end if;
end $$;
reset role;
select 'EXAM_RUNTIME_091_SQL_PASS';
