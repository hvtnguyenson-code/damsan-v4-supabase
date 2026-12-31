-- Validate new/replaced official exams, regardless of publishing route.
-- No backfill or rewrite of historical exams, submissions or grades.
create or replace function public._exam_integrity_has_content(p_value text)
returns boolean
language sql
immutable
set search_path = pg_catalog
as $$
  select coalesce(p_value ~* '<img[[:space:]][^>]*src[[:space:]]*=', false)
      or coalesce(
         btrim(regexp_replace(regexp_replace(regexp_replace(p_value,
           '<[^>]+>', '', 'g'), '&nbsp;|&#160;|&#xA0;', ' ', 'gi'),
           '[[:space:]]+', ' ', 'g')) !~ '^\.*$',
         false);
$$;

create or replace function public._guard_exam_question_integrity()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  q jsonb;
  part text;
  answer_key text;
  item text;
  choices text[];
  idx integer := 0;
begin
  -- An unchanged historical row is not revalidated merely for being touched.
  if TG_OP = 'UPDATE' then
    if new.cau_so is not distinct from old.cau_so then return new; end if;
  end if;
  if new.cau_so is null or jsonb_typeof(new.cau_so) <> 'array' then
    raise exception 'Mã đề %: dữ liệu câu hỏi không hợp lệ.', new.ma_de using errcode='22023';
  end if;
  if jsonb_array_length(new.cau_so) = 0 then
    raise exception 'Mã đề %: đề trống.', new.ma_de using errcode='22023';
  end if;
  for q in select value from jsonb_array_elements(new.cau_so) loop
    idx := idx+1;
    if jsonb_typeof(q) <> 'object' then
      raise exception 'Mã đề %, câu %: dữ liệu không hợp lệ.', new.ma_de, idx using errcode='22023';
    end if;
    part := coalesce(q->>'phan', q->>'Phan', '1');
    answer_key := btrim(coalesce(q->>'dap_an_dung', q->>'DapAnDung', ''));
    if not public._exam_integrity_has_content(coalesce(q->>'noi_dung',q->>'NoiDung')) then
      raise exception 'Mã đề %, câu %: thiếu nội dung.', new.ma_de, idx using errcode='22023';
    end if;
    if part in ('1','2') then
      choices := array[
        coalesce(q->>'A',q->>'DapAnA',q->>'a'), coalesce(q->>'B',q->>'DapAnB',q->>'b'),
        coalesce(q->>'C',q->>'DapAnC',q->>'c'), coalesce(q->>'D',q->>'DapAnD',q->>'d')];
      foreach item in array choices loop
        if not public._exam_integrity_has_content(item) then
          raise exception 'Mã đề %, câu %: phương án trống hoặc chỉ có dấu chấm.', new.ma_de, idx using errcode='22023';
        end if;
      end loop;
      if part='1' then
        if answer_key !~ '^[A-D]$' or (select count(distinct btrim(v)) from unnest(choices) as t(v)) <> 4 then
          raise exception 'Mã đề %, câu %: đáp án không hợp lệ hoặc phương án trùng.', new.ma_de, idx using errcode='22023';
        end if;
      elsif answer_key !~ '^[ĐS](-[ĐS]){3}$' then
        raise exception 'Mã đề %, câu %: cần đủ bốn đáp án Đúng/Sai.', new.ma_de, idx using errcode='22023';
      end if;
    elsif part='3' then
      if not public._exam_integrity_has_content(regexp_replace(answer_key, '^''', '')) then
        raise exception 'Mã đề %, câu %: thiếu đáp án.', new.ma_de, idx using errcode='22023';
      end if;
    else
      raise exception 'Mã đề %, câu %: phần không hợp lệ.', new.ma_de, idx using errcode='22023';
    end if;
  end loop;
  return new;
end;
$$;

drop trigger if exists exam_question_integrity_guard on public.de_thi;
create trigger exam_question_integrity_guard
before insert or update of cau_so on public.de_thi
for each row execute function public._guard_exam_question_integrity();
