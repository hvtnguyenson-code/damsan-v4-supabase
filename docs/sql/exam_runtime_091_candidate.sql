-- #218 DB upgrade, preserve live 090 RPC signatures including legacy defaults. Apply only after release gates.
-- Existing live definitions captured 2026-12-09; scoring math unchanged.
begin;
create table if not exists public.exam_attempt_violations_091 (
 phong_id uuid not null references public.phong_thi(id) on delete cascade,
 hs_id uuid not null references public.hoc_sinh(id) on delete cascade,
 room_opened_at bigint not null,
 reset_version bigint not null check (reset_version>=0),
 violation_count integer not null check (violation_count in (1,2,3,88)),
 updated_at timestamptz not null default now(),
 primary key (phong_id,hs_id,room_opened_at,reset_version)
);
alter table public.exam_attempt_violations_091 enable row level security;
revoke all on public.exam_attempt_violations_091 from public,anon,authenticated;

create or replace function public.rpc_hoc_sinh_record_violation_091(
 p_student_token text,p_phong_id uuid,p_room_opened_at bigint,p_student_reset_version bigint,p_so_lan integer
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_hs uuid; v_student record; v_room record; v_reset bigint;
begin
 v_hs:=public._student_session_hs_id(p_student_token);
 if v_hs is null then return jsonb_build_object('status','error','code','invalid_session'); end if;
 if p_so_lan is null or p_so_lan not in (1,2,3,88) or p_room_opened_at is null or p_student_reset_version is null or p_student_reset_version<0 then
   return jsonb_build_object('status','error','code','invalid_violation');
 end if;
 select id,truong_id,lop,ma_hs into v_student from public.hoc_sinh where id=v_hs;
 if not found then return jsonb_build_object('status','error','code','invalid_student'); end if;
 select id,truong_id,doi_tuong,trang_thai,thoi_gian_mo into v_room from public.phong_thi
 where id=p_phong_id and truong_id=v_student.truong_id for share;
 if not found then return jsonb_build_object('status','error','code','room_forbidden'); end if;
 if v_room.doi_tuong is not null and v_room.doi_tuong<>'TatCa'
 and not (v_student.lop=any(regexp_split_to_array(v_room.doi_tuong,'\s*,\s*')) or v_student.ma_hs=any(regexp_split_to_array(v_room.doi_tuong,'\s*,\s*'))) then
   return jsonb_build_object('status','error','code','room_forbidden');
 end if;
 if v_room.thoi_gian_mo is distinct from p_room_opened_at then return jsonb_build_object('status','error','code','room_attempt_changed'); end if;
 select reset_version into v_reset from public.student_room_attempt_state where phong_id=p_phong_id and hs_id=v_hs;
 if coalesce(v_reset,0)<>p_student_reset_version then return jsonb_build_object('status','error','code','student_attempt_changed'); end if;
 if v_room.trang_thai not in ('MO_PHONG','THU_BAI','XEM_DAP_AN','CONG_BO_DIEM') then return jsonb_build_object('status','error','code','room_not_open'); end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_phong_id::text || ':' || v_hs::text,91));
 insert into public.exam_attempt_violations_091(phong_id,hs_id,room_opened_at,reset_version,violation_count)
 values(p_phong_id,v_hs,p_room_opened_at,p_student_reset_version,p_so_lan)
 on conflict(phong_id,hs_id,room_opened_at,reset_version) do update
 set violation_count=greatest(public.exam_attempt_violations_091.violation_count,excluded.violation_count),updated_at=now();
 update public.ket_qua set so_lan_vi_pham=greatest(coalesce(so_lan_vi_pham,0),p_so_lan)
 where phong_id=p_phong_id and hs_id=v_hs and truong_id=v_student.truong_id;
 return jsonb_build_object('status','success');
end;
$$;
revoke all on function public.rpc_hoc_sinh_record_violation_091(text,uuid,bigint,bigint,integer) from public,anon,authenticated;
grant execute on function public.rpc_hoc_sinh_record_violation_091(text,uuid,bigint,bigint,integer) to anon,authenticated;

CREATE OR REPLACE FUNCTION public.rpc_hoc_sinh_receive_submission(p_student_token text, p_attempt_id uuid, p_phong_id uuid, p_ma_de text, p_raw_answers jsonb, p_client_submitted_at timestamp with time zone, p_room_opened_at bigint, p_student_reset_version bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_hs_id uuid;
  v_student record;
  v_submission public.exam_submissions%rowtype;
  v_room public.phong_thi%rowtype;
  v_exam_count integer;
  v_clean_ma_hs text;
  v_hash bigint := 0;
  v_char_code integer;
  v_exam_index integer;
  v_expected_ma_de text;
  v_server_reset_version bigint := 0;
begin
  if p_student_token is null or btrim(p_student_token)='' then
    return jsonb_build_object('status','error','code','invalid_session','message','Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');
  end if;
  if p_attempt_id is null or p_phong_id is null or p_raw_answers is null
     or jsonb_typeof(p_raw_answers)<>'array' or coalesce(trim(p_ma_de),'')='' then
    return jsonb_build_object('status','error','message','Dữ liệu nộp bài không hợp lệ.');
  end if;

  v_hs_id := public._student_session_hs_id(p_student_token);
  if v_hs_id is null then return jsonb_build_object('status','error','code','invalid_session','message','Phiên đăng nhập không hợp lệ hoặc đã hết hạn.'); end if;
  select id,truong_id,ma_hs,lop into v_student from public.hoc_sinh where id=v_hs_id;
  if not found then return jsonb_build_object('status','error','message','Học sinh không tồn tại.'); end if;

  select * into v_room from public.phong_thi
  where id=p_phong_id and truong_id=v_student.truong_id limit 1 for share;
  if not found or v_room.trang_thai not in ('MO_PHONG','THU_BAI','XEM_DAP_AN','CONG_BO_DIEM') then
    return jsonb_build_object('status','error','message','Phòng thi không nhận bài.');
  end if;
  if p_room_opened_at is null or v_room.thoi_gian_mo is distinct from p_room_opened_at then
    return jsonb_build_object('status','error','code','room_attempt_changed','message','Lượt thi đã được reset.');
  end if;

  select coalesce(reset_version,0) into v_server_reset_version
  from public.student_room_attempt_state where phong_id=p_phong_id and hs_id=v_hs_id;
  v_server_reset_version := coalesce(v_server_reset_version,0);
  if coalesce(p_student_reset_version,0) <> v_server_reset_version then
    return jsonb_build_object('status','error','code','student_attempt_changed','message','Lượt làm bài của học sinh đã được giáo viên reset.');
  end if;

  if v_room.doi_tuong is not null and v_room.doi_tuong<>'TatCa'
     and not (v_student.lop=any(regexp_split_to_array(v_room.doi_tuong,'\s*,\s*'))
       or v_student.ma_hs=any(regexp_split_to_array(v_room.doi_tuong,'\s*,\s*'))) then
    return jsonb_build_object('status','error','message','Học sinh không thuộc phòng thi.');
  end if;

  select * into v_submission from public.exam_submissions where attempt_id=p_attempt_id;
  if found then
    if v_submission.hs_id=v_hs_id and v_submission.truong_id=v_student.truong_id and v_submission.phong_id=p_phong_id then
      return jsonb_build_object('status','received','submission_id',v_submission.id,'attempt_id',v_submission.attempt_id,'received_at',v_submission.received_at);
    end if;
    return jsonb_build_object('status','error','message','Attempt ID không hợp lệ hoặc đã tồn tại.');
  end if;

  select count(*) into v_exam_count from public.de_thi where phong_id=p_phong_id;
  if v_exam_count=0 then return jsonb_build_object('status','error','message','Phòng thi chưa có đề thi.'); end if;
  v_clean_ma_hs := trim(v_student.ma_hs);
  if v_clean_ma_hs ~ '^[0-9]+$' then
    v_exam_index := cast(v_clean_ma_hs as int) % v_exam_count;
  else
    for i in 1..length(v_clean_ma_hs) loop
      v_char_code := ascii(substr(v_clean_ma_hs,i,1));
      v_hash := ((v_hash*31)+v_char_code) % 2147483647;
    end loop;
    v_exam_index := v_hash % v_exam_count;
  end if;
  select ma_de into v_expected_ma_de from public.de_thi
  where phong_id=p_phong_id order by ma_de asc offset v_exam_index limit 1;
  if v_expected_ma_de is null or trim(p_ma_de)<>trim(v_expected_ma_de) then
    return jsonb_build_object('status','error','code','exam_assignment_mismatch','message','Mã đề thi không khớp với đề thi được phân công.');
  end if;

  insert into public.exam_submissions(attempt_id,truong_id,phong_id,hs_id,ma_de,raw_answers,status,client_submitted_at)
  values(p_attempt_id,v_student.truong_id,p_phong_id,v_hs_id,v_expected_ma_de,p_raw_answers,'received',p_client_submitted_at)
  on conflict do nothing returning * into v_submission;

  if not found then
    select * into v_submission from public.exam_submissions
    where phong_id=p_phong_id and hs_id=v_hs_id and truong_id=v_student.truong_id;
  end if;
  if v_submission.id is null or v_submission.attempt_id is distinct from p_attempt_id then
    return jsonb_build_object('status','error','code','submission_conflict','message','Không thể hoàn tất nộp bài do xung đột dữ liệu.');
  end if;
  return jsonb_build_object('status','received','submission_id',v_submission.id,'attempt_id',v_submission.attempt_id,'received_at',v_submission.received_at);
end;
$function$;

revoke all on function public.rpc_hoc_sinh_receive_submission(text,uuid,uuid,text,jsonb,timestamptz,bigint,bigint) from public,anon,authenticated;
grant execute on function public.rpc_hoc_sinh_receive_submission(text,uuid,uuid,text,jsonb,timestamptz,bigint,bigint) to anon,authenticated;
create or replace function public.rpc_hoc_sinh_receive_submission(
 p_student_token text,p_attempt_id uuid,p_phong_id uuid,p_ma_de text,p_raw_answers jsonb,p_client_submitted_at timestamptz default null,p_room_opened_at bigint default null
) returns jsonb language sql security definer set search_path='' as $$
 select public.rpc_hoc_sinh_receive_submission(p_student_token,p_attempt_id,p_phong_id,p_ma_de,p_raw_answers,p_client_submitted_at,p_room_opened_at,0::bigint)
$$;
revoke all on function public.rpc_hoc_sinh_receive_submission(text,uuid,uuid,text,jsonb,timestamptz,bigint) from public,anon,authenticated;
grant execute on function public.rpc_hoc_sinh_receive_submission(text,uuid,uuid,text,jsonb,timestamptz,bigint) to anon,authenticated;
create or replace function public.rpc_hoc_sinh_receive_submission_091(
 p_student_token text,p_attempt_id uuid,p_phong_id uuid,p_ma_de text,p_raw_answers jsonb,p_client_submitted_at timestamptz,p_room_opened_at bigint,p_student_reset_version bigint,p_so_lan integer
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_result jsonb;
begin
 if p_so_lan is null or p_so_lan not in (0,1,2,3,88) then return jsonb_build_object('status','error','code','invalid_violation'); end if;
 v_result:=public.rpc_hoc_sinh_receive_submission(p_student_token,p_attempt_id,p_phong_id,p_ma_de,p_raw_answers,p_client_submitted_at,p_room_opened_at,p_student_reset_version);
 if v_result->>'status'='received' and p_so_lan>0 then
   -- Only the canonical matching receipt may carry violation metadata. Any unexpected failure rolls back this transaction.
   if public.rpc_hoc_sinh_record_violation_091(p_student_token,p_phong_id,p_room_opened_at,p_student_reset_version,p_so_lan)->>'status' is distinct from 'success' then
     raise exception 'Could not persist violation metadata for receipt';
   end if;
 end if;
 return v_result;
end;
$$;
revoke all on function public.rpc_hoc_sinh_receive_submission_091(text,uuid,uuid,text,jsonb,timestamptz,bigint,bigint,integer) from public,anon,authenticated;
grant execute on function public.rpc_hoc_sinh_receive_submission_091(text,uuid,uuid,text,jsonb,timestamptz,bigint,bigint,integer) to anon,authenticated;

CREATE OR REPLACE FUNCTION public.rpc_reset_students_in_room(p_staff_token text, p_ma_gv text, p_truong_id uuid, p_phong_id uuid, p_hs_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_gv_id uuid;
  v_teacher record;
  v_valid_ids uuid[];
  v_results integer := 0;
  v_submissions integer := 0;
  v_targets integer := 0;
begin
  v_gv_id := public._staff_session_gv_id(p_staff_token);
  if v_gv_id is null then
    return jsonb_build_object('status','error','code','staff_session_invalid','message','Phiên làm việc không hợp lệ hoặc đã hết hạn.');
  end if;

  select id, ma_gv, truong_id, quyen into v_teacher
  from public.giao_vien where id=v_gv_id;

  if not found or v_teacher.ma_gv is distinct from trim(p_ma_gv)
     or (v_teacher.quyen <> 'Admin' and p_truong_id is distinct from v_teacher.truong_id)
     or not exists(select 1 from public.phong_thi where id=p_phong_id and truong_id=p_truong_id) then
    return jsonb_build_object('status','error','message','Không xác thực được giáo viên hoặc phòng thi.');
  end if;

  if p_hs_ids is null or cardinality(p_hs_ids)=0 then
    return jsonb_build_object('status','error','message','Chưa chọn học sinh cần reset.');
  end if;

  select array_agg(h.id order by h.id) into v_valid_ids
  from public.hoc_sinh h
  where h.truong_id=p_truong_id and h.id=any(p_hs_ids);

  if v_valid_ids is null or cardinality(v_valid_ids) <> cardinality(array(select distinct unnest(p_hs_ids))) then
    return jsonb_build_object('status','error','message','Danh sách học sinh không hợp lệ hoặc không thuộc trường hiện tại.');
  end if;

  perform 1 from public.phong_thi where id=p_phong_id and truong_id=p_truong_id for update;
  if not found then return jsonb_build_object('status','error','message','Phòng thi không tồn tại.'); end if;
  v_targets := cardinality(v_valid_ids);

  delete from public.ket_qua
  where phong_id=p_phong_id and hs_id=any(v_valid_ids);
  get diagnostics v_results = row_count;

  delete from public.exam_submissions
  where phong_id=p_phong_id and hs_id=any(v_valid_ids);
  get diagnostics v_submissions = row_count;

  insert into public.student_room_attempt_state(phong_id,hs_id,reset_version,reset_at,updated_at)
  select p_phong_id, x, 1, now(), now() from unnest(v_valid_ids) x
  on conflict (phong_id,hs_id) do update
  set reset_version=public.student_room_attempt_state.reset_version+1,
      reset_at=now(),
      updated_at=now();

  perform realtime.send(
    jsonb_build_object('reason','targeted_reset'),
    'room_sync',
    'room:' || p_phong_id::text,
    false
  );

  return jsonb_build_object(
    'status','success',
    'targets',v_targets,
    'ket_qua_deleted',v_results,
    'submissions_deleted',v_submissions
  );
end;
$function$;

revoke all on function public.rpc_reset_students_in_room(text,text,uuid,uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.rpc_reset_students_in_room(text,text,uuid,uuid,uuid[]) to anon,authenticated;
CREATE OR REPLACE FUNCTION public.rpc_grade_submission(p_submission_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_submission public.exam_submissions%rowtype;
  v_room_id uuid;
  v_hs_id uuid;
  v_violation_count integer := 0;
  v_assessment_type text;
  v_scoring_config jsonb;
  v_exam jsonb;
  v_question jsonb;
  v_answer text;
  v_correct text;
  v_part text;
  v_part2_correct text;
  v_part2_answer text;
  v_part2_matches integer;
  v_part2_index integer;
  v_part2_answer_slots text[];
  v_part2_correct_slots text[];
  v_points numeric := 0;
  v_raw_sum numeric := 0;
  v_final_score numeric := 0;
  v_details jsonb := '[]'::jsonb;
  v_index integer;
  v_total_questions integer := 0;

  v_p1_count integer := 0;
  v_p2_count integer := 0;
  v_p3_count integer := 0;
  v_p1_earned numeric := 0;
  v_p2_earned numeric := 0;
  v_p3_earned numeric := 0;
  v_p1_max numeric := 0;
  v_p2_max numeric := 0;
  v_p3_max numeric := 0;

  v_p1_weight numeric := 0;
  v_p2_weight numeric := 0;
  v_p3_weight numeric := 0;
  v_p1_score numeric := 0;
  v_p2_score numeric := 0;
  v_p3_score numeric := 0;
begin
  select es.phong_id,es.hs_id into v_room_id,v_hs_id
  from public.exam_submissions es join public.phong_thi pt on pt.id=es.phong_id
  where es.id=p_submission_id for share of pt;
  if not found then return jsonb_build_object('status','error','message','Khong tim thay submission.'); end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_room_id::text || ':' || v_hs_id::text, 91));
  select * into v_submission from public.exam_submissions where id = p_submission_id for update;
  if not found then
    return jsonb_build_object('status', 'error', 'message', 'Khong tim thay submission.');
  end if;
  if v_submission.status = 'graded' then
    return jsonb_build_object('status', 'graded', 'submission_id', v_submission.id,
      'score', v_submission.score, 'graded_at', v_submission.graded_at);
  end if;

  update public.exam_submissions set status = 'grading', grading_error = null, updated_at = now()
  where id = v_submission.id;

  select assessment_type, scoring_config
  into v_assessment_type, v_scoring_config
  from public.phong_thi
  where id = v_submission.phong_id;

  if not found then
    raise exception 'Room not found for stored submission';
  end if;

  v_assessment_type := coalesce(v_assessment_type, 'LEGACY');
  v_scoring_config := coalesce(v_scoring_config, '{}'::jsonb);

  select case when jsonb_typeof(cau_so) = 'string' then (cau_so #>> '{}')::jsonb else cau_so end
  into v_exam from public.de_thi
  where phong_id = v_submission.phong_id and ma_de = v_submission.ma_de limit 1;
  if v_exam is null or jsonb_typeof(v_exam) <> 'array' then
    raise exception 'Exam data not found for stored room and exam code';
  end if;

  v_total_questions := jsonb_array_length(v_exam);

  for v_question, v_index in select value, ordinality::integer
    from jsonb_array_elements(v_exam) with ordinality
  loop
    v_part := coalesce(v_question->>'phan', v_question->>'Phan', '1');
    v_answer := coalesce(v_submission.raw_answers -> (v_index - 1) ->> 'chon', '');
    v_correct := coalesce(v_question->>'dap_an_dung', v_question->>'DapAnDung', '');
    v_points := 0;

    if v_part = '1' then
      v_p1_count := v_p1_count + 1;
      if upper(trim(v_answer)) = upper(trim(v_correct)) and trim(v_answer) <> '' then
        v_points := 0.25;
      end if;
      v_p1_earned := v_p1_earned + v_points;
    elsif v_part = '2' then
      v_p2_count := v_p2_count + 1;
      v_part2_answer_slots := string_to_array(v_answer, '-');
      v_part2_correct_slots := string_to_array(v_correct, '-');
      v_part2_matches := 0;
      for v_part2_index in 1..4 loop
        v_part2_answer := translate(upper(trim(coalesce(v_part2_answer_slots[v_part2_index], ''))), 'Đ', 'D');
        v_part2_correct := translate(upper(trim(coalesce(v_part2_correct_slots[v_part2_index], ''))), 'Đ', 'D');
        if v_part2_answer <> '' and v_part2_answer = v_part2_correct then
          v_part2_matches := v_part2_matches + 1;
        end if;
      end loop;
      v_points := case v_part2_matches when 1 then 0.1 when 2 then 0.25 when 3 then 0.5 when 4 then 1.0 else 0 end;
      v_p2_earned := v_p2_earned + v_points;
    elsif v_part = '3' then
      v_p3_count := v_p3_count + 1;
      if regexp_replace(lower(replace(replace(v_answer, ',', '.'), '''', '')), '\s', '', 'g') <> ''
        and regexp_replace(lower(replace(replace(v_answer, ',', '.'), '''', '')), '\s', '', 'g') = regexp_replace(lower(replace(replace(v_correct, ',', '.'), '''', '')), '\s', '', 'g') then
        v_points := 0.25;
      end if;
      v_p3_earned := v_p3_earned + v_points;
    else
      if v_assessment_type = 'LEGACY' then
        if regexp_replace(lower(replace(replace(v_answer, ',', '.'), '''', '')), '\s', '', 'g') <> ''
          and regexp_replace(lower(replace(replace(v_answer, ',', '.'), '''', '')), '\s', '', 'g') = regexp_replace(lower(replace(replace(v_correct, ',', '.'), '''', '')), '\s', '', 'g') then
          v_points := 0.25;
        end if;
      else
        raise exception 'Unknown question part % in assessment type %', v_part, v_assessment_type;
      end if;
    end if;

    v_raw_sum := v_raw_sum + v_points;
    v_details := v_details || jsonb_build_array(jsonb_build_object('q', v_index, 'phan', v_part, 'chon', v_answer, 'dung', v_correct, 'diem', v_points));
  end loop;

  v_p1_max := v_p1_count * 0.25;
  v_p2_max := v_p2_count * 1.0;
  v_p3_max := v_p3_count * 0.25;

  if v_assessment_type = 'LEGACY' then
    v_final_score := v_raw_sum;
  elsif v_assessment_type = 'TOT_NGHIEP' then
    if (v_p1_count + v_p2_count + v_p3_count) <> v_total_questions then
      raise exception 'TOT_NGHIEP exam contains invalid question parts';
    end if;
    v_final_score := v_p1_earned + v_p2_earned + v_p3_earned;
  elsif v_assessment_type = 'MCQ_ONLY' then
    if v_p1_count <> v_total_questions or v_p1_count < 1 or v_p1_max <= 0 then
      raise exception 'MCQ_ONLY requires all questions to be Part 1 (at least 1 question)';
    end if;
    v_final_score := round((v_p1_earned / v_p1_max) * 10, 2);
  elsif v_assessment_type = 'TRUE_FALSE_ONLY' then
    if v_p2_count <> v_total_questions or v_p2_count < 1 or v_p2_max <= 0 then
      raise exception 'TRUE_FALSE_ONLY requires all questions to be Part 2 (at least 1 question)';
    end if;
    v_final_score := round((v_p2_earned / v_p2_max) * 10, 2);
  elsif v_assessment_type = 'SHORT_ONLY' then
    if v_p3_count <> v_total_questions or v_p3_count < 1 or v_p3_max <= 0 then
      raise exception 'SHORT_ONLY requires all questions to be Part 3 (at least 1 question)';
    end if;
    v_final_score := round((v_p3_earned / v_p3_max) * 10, 2);
  elsif v_assessment_type = 'CUSTOM' then
    if (v_p1_count + v_p2_count + v_p3_count) <> v_total_questions or v_total_questions < 1 then
      raise exception 'CUSTOM exam contains invalid question parts or no questions';
    end if;
    if jsonb_typeof(v_scoring_config) <> 'object'
      or not (v_scoring_config ? 'p1_weight')
      or not (v_scoring_config ? 'p2_weight')
      or not (v_scoring_config ? 'p3_weight') then
      raise exception 'CUSTOM scoring_config must be an object with p1_weight, p2_weight, p3_weight';
    end if;

    begin
      v_p1_weight := (v_scoring_config->>'p1_weight')::numeric;
      v_p2_weight := (v_scoring_config->>'p2_weight')::numeric;
      v_p3_weight := (v_scoring_config->>'p3_weight')::numeric;
    exception when others then
      raise exception 'CUSTOM weights must be valid numeric values';
    end;

    if v_p1_weight is null
       or v_p2_weight is null
       or v_p3_weight is null then
      raise exception 'CUSTOM weights must be valid numeric values';
    end if;

    if v_p1_weight < 0 or v_p1_weight > 10
      or v_p2_weight < 0 or v_p2_weight > 10
      or v_p3_weight < 0 or v_p3_weight > 10 then
      raise exception 'CUSTOM weights must each be between 0 and 10';
    end if;

    if (v_p1_weight + v_p2_weight + v_p3_weight) <> 10 then
      raise exception 'CUSTOM weights must sum to exactly 10';
    end if;

    if v_p1_count = 0 and v_p1_weight <> 0 then
      raise exception 'CUSTOM p1_weight must be 0 when Part 1 has no questions';
    end if;
    if v_p2_count = 0 and v_p2_weight <> 0 then
      raise exception 'CUSTOM p2_weight must be 0 when Part 2 has no questions';
    end if;
    if v_p3_count = 0 and v_p3_weight <> 0 then
      raise exception 'CUSTOM p3_weight must be 0 when Part 3 has no questions';
    end if;

    v_p1_score := case when v_p1_max > 0 then (v_p1_earned / v_p1_max) * v_p1_weight else 0 end;
    v_p2_score := case when v_p2_max > 0 then (v_p2_earned / v_p2_max) * v_p2_weight else 0 end;
    v_p3_score := case when v_p3_max > 0 then (v_p3_earned / v_p3_max) * v_p3_weight else 0 end;

    v_final_score := round(v_p1_score + v_p2_score + v_p3_score, 2);
  else
    raise exception 'Unsupported assessment_type: %', v_assessment_type;
  end if;

  select coalesce(max(v.violation_count),0) into v_violation_count
  from public.exam_attempt_violations_091 v
  join public.phong_thi pt on pt.id=v.phong_id and pt.thoi_gian_mo=v.room_opened_at
  left join public.student_room_attempt_state st on st.phong_id=v.phong_id and st.hs_id=v.hs_id
  where v.phong_id=v_submission.phong_id and v.hs_id=v_submission.hs_id
    and v.reset_version=coalesce(st.reset_version,0);
  insert into public.ket_qua (truong_id, phong_id, hs_id, ma_de, diem, chi_tiet, so_lan_vi_pham)
  values (v_submission.truong_id, v_submission.phong_id, v_submission.hs_id, v_submission.ma_de, v_final_score, v_details, v_violation_count)
  on conflict (phong_id, hs_id) do update set truong_id = excluded.truong_id,
    ma_de = excluded.ma_de, diem = excluded.diem, chi_tiet = excluded.chi_tiet,
    so_lan_vi_pham=greatest(coalesce(public.ket_qua.so_lan_vi_pham,0),excluded.so_lan_vi_pham);

  update public.exam_submissions set status = 'graded', score = v_final_score,
    grading_details = v_details, graded_at = now(), grading_error = null, updated_at = now()
  where id = v_submission.id;
  return jsonb_build_object('status', 'graded', 'submission_id', v_submission.id,
    'score', v_final_score, 'graded_at', now());
exception when others then
  update public.exam_submissions set status = 'grading_error', grading_error = left(sqlerrm, 1000), updated_at = now()
  where id = p_submission_id;
  return jsonb_build_object('status', 'error', 'submission_id', p_submission_id, 'message', 'Grading pending.');
end;
$function$;

revoke all on function public.rpc_grade_submission(uuid) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION public.rpc_hoc_sinh_room_info(p_student_token text, p_ma_phong text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_hs_id uuid;
  v_student record;
  v_room record;
  v_reset_version bigint := 0;
begin
  if p_student_token is null or btrim(p_student_token) = '' or p_ma_phong is null or btrim(p_ma_phong) = '' then
    return jsonb_build_object('status', 'error', 'code', 'invalid_session', 'message', 'Tham số không hợp lệ.');
  end if;
  v_hs_id := public._student_session_hs_id(p_student_token);
  if v_hs_id is null then
    return jsonb_build_object('status', 'error', 'code', 'invalid_session', 'message', 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');
  end if;
  select id, truong_id, lop, ma_hs into v_student from public.hoc_sinh where id=v_hs_id;
  if not found then return jsonb_build_object('status','error','message','Học sinh không tồn tại.'); end if;

  select pt.id,pt.trang_thai,pt.thoi_gian,pt.thoi_gian_mo,pt.doi_tuong,
         case when mh.id is not null then jsonb_build_object('ten_mon',mh.ten_mon) else null end as mon_hoc
  into v_room
  from public.phong_thi pt
  left join public.mon_hoc mh on mh.id=pt.mon_id
  where pt.truong_id=v_student.truong_id and pt.ma_phong=trim(p_ma_phong)
  limit 1;
  if not found then return jsonb_build_object('status','error','message','Không tìm thấy phòng thi này.'); end if;

  if v_room.doi_tuong is not null and v_room.doi_tuong <> 'TatCa'
     and not (v_student.lop = any(regexp_split_to_array(v_room.doi_tuong,'\s*,\s*'))
       or v_student.ma_hs = any(regexp_split_to_array(v_room.doi_tuong,'\s*,\s*'))) then
    return jsonb_build_object('status','error','message','Bạn không có quyền tham gia phòng thi này do không thuộc đối tượng được giao bài.');
  end if;

  select coalesce(reset_version,0) into v_reset_version
  from public.student_room_attempt_state where phong_id=v_room.id and hs_id=v_hs_id;
  v_reset_version := coalesce(v_reset_version,0);

  return jsonb_build_object('status','success','room',jsonb_build_object(
    'id',v_room.id,'trang_thai',v_room.trang_thai,'thoi_gian',v_room.thoi_gian,
    'thoi_gian_mo',v_room.thoi_gian_mo,'doi_tuong',v_room.doi_tuong,'mon_hoc',v_room.mon_hoc,
    'student_reset_version',v_reset_version,'server_now_ms',floor(extract(epoch from clock_timestamp())*1000)::bigint,'violation_protocol',91
  ));
end;
$function$;

revoke all on function public.rpc_hoc_sinh_room_info(text,text) from public,anon,authenticated;
grant execute on function public.rpc_hoc_sinh_room_info(text,text) to anon,authenticated;
CREATE OR REPLACE FUNCTION public.rpc_lay_ket_qua_phong_gv(p_staff_token text, p_phong_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_gv_id uuid;
  v_gv record;
  v_room record;
  v_results jsonb;
  v_violations jsonb;
begin
  if p_staff_token is null or p_phong_id is null then
    return jsonb_build_object('status', 'error', 'message', 'Tham số không hợp lệ.');
  end if;

  v_gv_id := public._staff_session_gv_id(p_staff_token);
  if v_gv_id is null then
    return jsonb_build_object('status', 'error', 'code', 'staff_session_invalid', 'message', 'Phiên làm việc đã hết hạn.');
  end if;

  select id, truong_id, quyen into v_gv
  from public.giao_vien
  where id = v_gv_id;

  select id, truong_id into v_room
  from public.phong_thi
  where id = p_phong_id;

  if v_room.id is null then
    return jsonb_build_object('status', 'error', 'message', 'Phòng thi không tồn tại.');
  end if;

  if v_gv.id is null or (coalesce(v_gv.quyen, '') <> 'Admin' and v_room.truong_id is distinct from v_gv.truong_id) then
    return jsonb_build_object('status', 'error', 'message', 'Không có quyền truy cập phòng thi này.');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', kq.id,
    'phong_id', kq.phong_id,
    'hs_id', kq.hs_id,
    'ma_de', kq.ma_de,
    'diem', kq.diem,
    'chi_tiet', kq.chi_tiet,
    'so_lan_vi_pham', coalesce(kq.so_lan_vi_pham, 0),
    'created_at', kq.created_at,
    'hoc_sinh', case when hs.id is not null then jsonb_build_object(
      'ma_hs', hs.ma_hs,
      'ho_ten', hs.ho_ten,
      'lop', hs.lop
    ) else null end
  ) order by kq.created_at desc), '[]'::jsonb)
  into v_results
  from public.ket_qua kq
  left join public.hoc_sinh hs on hs.id = kq.hs_id
  where kq.phong_id = p_phong_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'hs_id',v.hs_id,'ma_hs',hs.ma_hs,'ho_ten',hs.ho_ten,'lop',hs.lop,'so_lan_vi_pham',v.violation_count
  ) order by hs.ma_hs),'[]'::jsonb) into v_violations
  from public.exam_attempt_violations_091 v
  join public.phong_thi pt on pt.id=v.phong_id and pt.thoi_gian_mo=v.room_opened_at
  join public.hoc_sinh hs on hs.id=v.hs_id and hs.truong_id=pt.truong_id
  left join public.student_room_attempt_state st on st.phong_id=v.phong_id and st.hs_id=v.hs_id
  where v.phong_id=p_phong_id and v.reset_version=coalesce(st.reset_version,0);
  return jsonb_build_object('status', 'success', 'results', v_results,'violations',v_violations);
end;
$function$;

revoke all on function public.rpc_lay_ket_qua_phong_gv(text,uuid) from public,anon,authenticated;
grant execute on function public.rpc_lay_ket_qua_phong_gv(text,uuid) to anon,authenticated;
-- Old three-argument violation RPC is legacy-only. It cannot provide generation-bound evidence.
commit;
