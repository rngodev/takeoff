-- Summarizes an rngo eval from its log.sqlite. CI prints it into the job
-- summary (`sqlite3 -markdown`), and scripts/eval-local.sh into the terminal.
select 'Inputs by effect' as '';
select effect, count(*) as inputs from inputs group by effect order by inputs desc;
select 'Outputs by channel' as '';
select channel, level, count(*) as outputs from outputs group by channel, level;
select 'Browser actions' as '';
select i.effect as action, count(distinct i.id) as runs,
  count(distinct case when o.level = 'error' then i.id end) as failed
from inputs i left join outputs o on o.input_id = i.id
where i.effect like 'browser.%' group by i.effect order by i.effect;
select 'Browser failures' as '';
select i.effect as action, i.data ->> '$.steps[0].goto' as page, o.data as error
from outputs o join inputs i on i.id = o.input_id
where o.channel = 'browser' and o.level = 'error'
  and o.data not like 'command exited with %'
order by o.rowid limit 50;
select 'Signals' as '';
select data ->> '$.key' as signal, data ->> '$.value' as value,
  data ->> '$.eval.passed' as passed, data ->> '$.error' as error
from metadata where type = 'signal' order by signal;
