-- Synthetic minimal schema; no production data or external connectivity.
create role anon nologin;
create role authenticated nologin;
create schema realtime;
create function realtime.send(jsonb,text,text,boolean) returns void language sql as $$ select $$;
create table public.hoc_sinh(id uuid primary key,truong_id uuid not null,ma_hs text not null,lop text not null,ho_ten text not null);
create table public.giao_vien(id uuid primary key,truong_id uuid not null,ma_gv text not null,quyen text not null);
create table public.mon_hoc(id uuid primary key,ten_mon text);
create table public.phong_thi(id uuid primary key,truong_id uuid not null,ma_phong text not null,mon_id uuid,doi_tuong text,trang_thai text,thoi_gian integer,thoi_gian_mo bigint,assessment_type text,scoring_config jsonb);
create table public.de_thi(phong_id uuid,ma_de text,cau_so jsonb,primary key(phong_id,ma_de));
create table public.student_room_attempt_state(phong_id uuid references public.phong_thi(id) on delete cascade,hs_id uuid references public.hoc_sinh(id) on delete cascade,reset_version bigint default 0 not null,reset_at timestamptz,updated_at timestamptz default now(),primary key(phong_id,hs_id));
create table public.exam_submissions(id uuid primary key default gen_random_uuid(),attempt_id uuid unique not null,truong_id uuid not null,phong_id uuid not null,hs_id uuid not null,ma_de text not null,raw_answers jsonb not null,status text not null,client_submitted_at timestamptz,received_at timestamptz not null default now(),score numeric,grading_details jsonb,graded_at timestamptz,grading_error text,updated_at timestamptz default now(),unique(phong_id,hs_id));
create table public.ket_qua(id uuid primary key default gen_random_uuid(),truong_id uuid,phong_id uuid,hs_id uuid,ma_de text not null,diem numeric,chi_tiet jsonb,created_at timestamptz default now(),so_lan_vi_pham integer default 0,unique(phong_id,hs_id));
create function public._student_session_hs_id(p_token text) returns uuid language sql stable as $$
select case p_token when 'fixture-student-a' then '10000000-0000-4000-8000-000000000001'::uuid when 'fixture-student-b' then '10000000-0000-4000-8000-000000000002'::uuid when 'fixture-student-other' then '10000000-0000-4000-8000-000000000003'::uuid when 'fixture-student-class' then '10000000-0000-4000-8000-000000000004'::uuid end
$$;
create function public._staff_session_gv_id(p_token text) returns uuid language sql stable as $$
select case p_token when 'fixture-staff' then '20000000-0000-4000-8000-000000000001'::uuid when 'fixture-staff-other' then '20000000-0000-4000-8000-000000000002'::uuid end
$$;
insert into public.hoc_sinh values
('10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','1','A','Fixture A'),
('10000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000001','2','A','Fixture B'),
('10000000-0000-4000-8000-000000000003','30000000-0000-4000-8000-000000000002','3','A','Fixture other school'),
('10000000-0000-4000-8000-000000000004','30000000-0000-4000-8000-000000000001','4','B','Fixture other class');
insert into public.giao_vien values ('20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','GV1','GV'),('20000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002','GV2','GV');
insert into public.phong_thi values ('40000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','FIXTURE',null,'A','MO_PHONG',50,1000,'LEGACY','{}');
insert into public.de_thi values ('40000000-0000-4000-8000-000000000001','101','[{"phan":"1","dap_an_dung":"A","diem":0.25}]');
