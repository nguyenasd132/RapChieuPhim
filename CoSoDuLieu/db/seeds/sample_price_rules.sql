-- Bảng giá demo, dành cho XiTrum, chưa xác minh theo biểu giá thực tế. Dùng định dạng 2D để mô phỏng rạp tiêu chuẩn.
-- Giá mẫu theo giờ địa phương của suất. VIP cộng 5.500đ vào cùng mức giá.
WITH gia_mau(code, days, time_from, time_to, price) AS (
    VALUES ('ADULT',ARRAY[1,2,3,4,5]::smallint[],NULL::time,time '17:00',70000),
           ('ADULT',ARRAY[1,2,3,4,5]::smallint[],time '17:00',NULL::time,85000),
           ('ADULT',ARRAY[6,7]::smallint[],NULL::time,NULL::time,100000),
           ('U23',NULL,NULL,NULL,60000), ('STUDENT',NULL,NULL,NULL,65000),
           ('CHILD',NULL,NULL,NULL,55000), ('SENIOR',NULL,NULL,NULL,55000)
), gia_can_nap(ticket_type_id,format_id,seat_type_id,days_of_week,time_from,time_to,price,valid_from,priority) AS (
    SELECT t.id,d.ma_dinh_dang,NULL,m.days,m.time_from,m.time_to,m.price,date '2000-01-01',0
    FROM gia_mau m JOIN ticket_types t USING (code)
    JOIN dinh_dang_chieu d ON d.ky_hieu IN ('2D','2D_PD','2D_LT')
    UNION ALL
    SELECT t.id,d.ma_dinh_dang,st.id,m.days,m.time_from,m.time_to,m.price+5500,date '2000-01-01',10
    FROM gia_mau m JOIN ticket_types t USING (code)
    JOIN dinh_dang_chieu d ON d.ky_hieu IN ('2D','2D_PD','2D_LT')
    JOIN seat_types st ON st.code='VIP'
    UNION ALL
    SELECT t.id,NULL,NULL,NULL,NULL,NULL,m.price,date '2000-01-01',-1
    FROM gia_mau m JOIN ticket_types t USING (code) WHERE t.code<>'ADULT'
)
INSERT INTO price_rules(ticket_type_id,format_id,seat_type_id,days_of_week,time_from,time_to,price,valid_from,priority)
SELECT ticket_type_id,format_id,seat_type_id,days_of_week,time_from,time_to,price,valid_from,priority FROM gia_can_nap m
WHERE NOT EXISTS (
    SELECT FROM price_rules p
    WHERE (p.ticket_type_id,p.format_id,p.seat_type_id,p.days_of_week,p.time_from,p.time_to,p.valid_from,p.priority)
          IS NOT DISTINCT FROM
          (m.ticket_type_id,m.format_id,m.seat_type_id,m.days_of_week,m.time_from,m.time_to,m.valid_from,m.priority)
);
