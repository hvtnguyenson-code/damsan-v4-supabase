#!/usr/bin/env bash
set -euo pipefail
# Reset transaction holds an exclusive room lock while an old receive waits.
# Wait until pg_locks proves the reset acquired the lock; no timing-only assumption.
psql -X -v ON_ERROR_STOP=1 > /tmp/exam-091-reset.log 2>&1 <<'SQL' &
begin;
select public.rpc_reset_students_in_room('fixture-staff','GV1','30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001',array['10000000-0000-4000-8000-000000000001'::uuid]);
select pg_sleep(4);
commit;
SQL
pid=$!
ready=0
for i in $(seq 1 40); do
 if [[ "$(psql -X -Atc "select count(*) from pg_stat_activity where query='select pg_sleep(4);' and state='active'")" -ge 1 ]]; then ready=1; break; fi
 sleep 0.1
done
if [[ "$ready" != 1 ]]; then wait "$pid" || true; cat /tmp/exam-091-reset.log; exit 1; fi
out="$(psql -X -At -v ON_ERROR_STOP=1 -c "select public.rpc_hoc_sinh_receive_submission('fixture-student-a','50000000-0000-4000-8000-000000000004','40000000-0000-4000-8000-000000000001','101','[{}]',now(),1000,1)->>'code'")"
wait "$pid"
[[ "$out" == student_attempt_changed ]]
[[ "$(psql -X -Atc "select count(*) from public.exam_submissions where hs_id='10000000-0000-4000-8000-000000000001'")" == 0 ]]
echo EXAM_RUNTIME_091_CONCURRENT_RESET_PASS
