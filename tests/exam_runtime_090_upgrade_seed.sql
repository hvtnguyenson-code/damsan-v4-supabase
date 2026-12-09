-- Create a separate, already graded legacy room to prove existing records and receipts survive DDL.
insert into public.phong_thi (id,truong_id,ma_phong,doi_tuong,trang_thai,thoi_gian,thoi_gian_mo,assessment_type,scoring_config)
values ('40000000-0000-4000-8000-000000000090','30000000-0000-4000-8000-000000000001','UPGRADE090','A','MO_PHONG',50,900,'LEGACY','{}');
insert into public.de_thi values ('40000000-0000-4000-8000-000000000090','101','[{"phan":"1","dap_an_dung":"A","diem":0.25}]');
do $$
declare r jsonb;
begin
 r:=public.rpc_hoc_sinh_receive_submission('fixture-student-a','50000000-0000-4000-8000-000000000090','40000000-0000-4000-8000-000000000090','101','[{"chon":"A"}]',now(),900);
 if r->>'status' is distinct from 'received' then raise exception 'baseline receipt failed: %',r; end if;
 r:=public.rpc_grade_submission((r->>'submission_id')::uuid);
 if r->>'status' is distinct from 'graded' or (r->>'score')::numeric is distinct from 0.25 then raise exception 'baseline grade failed: %',r; end if;
end $$;
create table public.fixture_upgrade_expected as
select es.id,es.attempt_id,es.raw_answers,es.received_at,es.status,es.score,kq.id as result_id,kq.diem,kq.chi_tiet
from public.exam_submissions es join public.ket_qua kq on kq.phong_id=es.phong_id and kq.hs_id=es.hs_id
where es.attempt_id='50000000-0000-4000-8000-000000000090';
