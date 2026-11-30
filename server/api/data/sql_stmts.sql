select * 
from enr_offerings
where lower(kind) = 'afterschool';

select * from enr_offering_grades where offering_id = 6;

select * from enr_schedules where offering_id = 40;


select * from enr_offerings where id = 40;


select * from enr_schedules where schedule_kind != 'weekly';

update enr_schedules set schedule_kind = 'date_span' where schedule_kind != 'weekly';
commit;

select DISTINCT schedule_kind from enr_schedules;

select * 
from enr_offerings where id in (106,104,105);

--- PRODUCTION SQL
WITH grade_ranges_for_afterschool AS (
SELECT id, offering_id, 
FIRST_VALUE(grade_label) OVER (
        PARTITION BY offering_id 
        ORDER BY sort_order ASC ) AS starting_grade,
LAST_VALUE(grade_label) OVER (
        PARTITION BY offering_id 
        ORDER BY sort_order ASC ) AS ending_grade
from 
enr_offering_grades
)
select 
offer.id,
-- start debug columns
min_grade, max_grade,

-- end debug columns
'Grades ' ||
case min_grade
	when 0 then '2'
	when 1 then '3'
	when 2 then '4'
	when 3 then '5'
	when 4 then '6'
	when 5 then '7'
	when 6 then '8'
end
|| '-' ||
case max_grade
	when 0 then '2'
	when 1 then '3'
	when 2 then '4'
	when 3 then '5'
	when 4 then '6'
	when 5 then '7'
	when 6 then '8'
end eligible_grades,
offer.title, 
offer.fee_cents/100 fee,
date_start,
date_end,
schedule.date_start,
    CASE STRFTIME('%m', schedule.date_start)
        WHEN '01' THEN 'Jan '
        WHEN '02' THEN 'Feb '
        WHEN '03' THEN 'Mar '
        WHEN '04' THEN 'Apr '
        WHEN '05' THEN 'May '
        WHEN '06' THEN 'Jun '
        WHEN '07' THEN 'Jul '
        WHEN '08' THEN 'Aug '
        WHEN '09' THEN 'Sep '
        WHEN '10' THEN 'Oct '
        WHEN '11' THEN 'Nov '
        WHEN '12' THEN 'Dec '
    END ||
STRFTIME('%d', schedule.date_start) start,
schedule.date_end,
    CASE STRFTIME('%m', schedule.date_end)
        WHEN '01' THEN 'Jan '
        WHEN '02' THEN 'Feb '
        WHEN '03' THEN 'Mar '
        WHEN '04' THEN 'Apr '
        WHEN '05' THEN 'May '
        WHEN '06' THEN 'Jun '
        WHEN '07' THEN 'Jul '
        WHEN '08' THEN 'Aug '
        WHEN '09' THEN 'Sep '
        WHEN '10' THEN 'Oct '
        WHEN '11' THEN 'Nov '
        WHEN '12' THEN 'Dec '
    END ||
STRFTIME('%d', schedule.date_end) end,
schedule.start_time_text,
schedule.end_time_text,
-- now if its weekly then show which day of week the session happens on
schedule.schedule_kind,
CASE schedule.weekday
        WHEN 7 THEN 'Sunday'
        WHEN 1 THEN 'Monday'
        WHEN 2 THEN 'Tuesday'
        WHEN 3 THEN 'Wednesday'
        WHEN 4 THEN 'Thursday'
        WHEN 5 THEN 'Friday'
        WHEN 6 THEN 'Saturday'
		else ''
    END AS day_name,
schedule.weekday
from enr_offerings offer,
-- enr_offering_grades grade,
( select offering_id,
min(sort_order) min_grade, 
max(sort_order) max_grade
from
enr_offering_grades
group by offering_id
) grade_range,
enr_schedules schedule
where offer.id = grade_range.offering_id
-- and grade.offering_id = grade_range.offering_id
-- and grade.sort_order in (min_grade, max_grade)
and offer.id = schedule.offering_id
and lower(kind) = 'afterschool'





