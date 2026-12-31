-- Run after the existing PostgreSQL runtime fixture and race cases.
begin;
do $$
declare
  room uuid := '40000000-0000-4000-8000-000000000001';
  valid_exam jsonb := '[{"phan":"1","noi_dung":"Q1","A":"X","B":"Y","C":"Z","D":"16°B).","dap_an_dung":"D"},{"phan":"2","noi_dung":"Q2","A":"X","B":"Y","C":"Z","D":"W","dap_an_dung":"S-Đ-S-Đ"},{"phan":"3","noi_dung":"Q3","dap_an_dung":"0"}]';
  bad jsonb;
  bad_cases jsonb[];
begin
  -- Existing legacy fixture rows survive the migration, even if not compliant.
  if not exists(select 1 from public.de_thi where phong_id=room and ma_de='101') then
    raise exception 'Historical fixture lost';
  end if;
  insert into public.de_thi(phong_id,ma_de,cau_so) values(room,'INTEGRITY-OK',valid_exam);
  bad_cases := array[
    '[]'::jsonb,
    jsonb_set(valid_exam,'{0,D}','"."'),
    jsonb_set(valid_exam,'{0,A}','" <b> </b> "'),
    jsonb_set(valid_exam,'{0,A}','"Y"'),
    jsonb_set(valid_exam,'{0,dap_an_dung}','"X"'),
    jsonb_set(valid_exam,'{1,dap_an_dung}','"Đ-Đ"'),
    jsonb_set(valid_exam,'{2,dap_an_dung}','""'),
    jsonb_set(valid_exam,'{0,noi_dung}','""')
  ];
  foreach bad in array bad_cases loop
    begin
      insert into public.de_thi(phong_id,ma_de,cau_so) values(room,'INTEGRITY-BAD',bad);
      raise exception 'Accepted invalid exam: %', bad;
    exception when sqlstate '22023' then null;
    end;
  end loop;
  begin
    update public.de_thi set cau_so=jsonb_set(valid_exam,'{0,D}','"."') where phong_id=room and ma_de='INTEGRITY-OK';
    raise exception 'Accepted invalid overwrite';
  exception when sqlstate '22023' then null;
  end;
  if (select cau_so from public.de_thi where phong_id=room and ma_de='INTEGRITY-OK') is distinct from valid_exam then
    raise exception 'Invalid overwrite changed official exam';
  end if;
  insert into public.de_thi(phong_id,ma_de,cau_so) values(room,'INTEGRITY-IMG',
    '[{"Phan":"1","NoiDung":"Q","DapAnA":"<img src=\"data:image/png;base64,AA\">","DapAnB":"&gt;","DapAnC":"=","DapAnD":"x<sup>2</sup>","DapAnDung":"A"}]');
  raise notice 'EXAM_QUESTION_INTEGRITY_SQL_PASS';
end; $$;
rollback;
