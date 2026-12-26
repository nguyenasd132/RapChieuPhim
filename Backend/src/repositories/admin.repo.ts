import { pool } from '../common/config.js';
import { queryRows, transaction } from '../common/http.js';
import { AdminPolicy } from '../models/index.js';

export const adminPolicies: Record<string, AdminPolicy> = {
  movies: {
    permission: 'phim:quan_ly',
    sql: `SELECT ma_phim AS id,ten_phim AS name,slug,thoi_luong AS minutes,phan_loai_tuoi AS rating,mo_ta AS description,ngay_khoi_chieu AS release_date,trang_thai AS status FROM phim WHERE deleted_at IS NULL AND fn_co_quyen($1,'phim:quan_ly') ORDER BY ma_phim DESC LIMIT 200`
  },
  rooms: {
    permission: 'phong:quan_ly',
    sql: `SELECT p.ma_phong AS id,p.ma_rap AS cinema,r.ten_rap AS cinema_name,p.ten_phong AS name,p.loai_phong AS type,p.suc_chua AS capacity,p.dang_hoat_dong AS active,count(g.ma_ghe) FILTER(WHERE g.dang_hoat_dong) AS seats,count(g.ma_ghe) AS total_seats,count(g.ma_ghe) FILTER(WHERE NOT g.dang_hoat_dong) AS maintenance_seats FROM phong_chieu p JOIN rap_chieu_phim r USING(ma_rap) LEFT JOIN ghe g USING(ma_phong) WHERE fn_thuoc_rap($1,p.ma_rap) GROUP BY p.ma_phong,r.ten_rap ORDER BY p.ma_phong`
  },
  seats: {
    permission: 'phong:quan_ly',
    sql: `SELECT g.ma_ghe AS id,g.ma_phong AS room,g.hang_ghe AS row,g.so_ghe AS number,g.ten_ghe AS name,g.loai_ghe AS type,g.dang_hoat_dong AS active,g.pair_seat_id AS pair_id FROM ghe g JOIN phong_chieu p USING(ma_phong) WHERE fn_thuoc_rap($1,p.ma_rap) ORDER BY g.ma_phong,g.hang_ghe,g.so_ghe LIMIT 5000`
  },
  'seats-bulk': {
    permission: 'phong:quan_ly',
    sql: ''
  },
  'seats-batch': {
    permission: 'phong:quan_ly',
    sql: ''
  },
  cinemas: {
    permission: 'phong:quan_ly',
    sql: `SELECT ma_rap AS id,ma_code AS code,ten_rap AS name,dia_chi AS address FROM rap_chieu_phim WHERE fn_thuoc_rap($1,ma_rap) ORDER BY ma_rap`
  },
  screenings: {
    permission: 'lich_chieu:quan_ly',
    sql: `SELECT s.ma_suat AS id,s.ma_phim AS movie_id,f.ten_phim AS movie,s.ma_phong AS room,p.ten_phong AS room_name,p.ma_rap AS cinema,s.ma_dinh_dang AS format_id,d.ten_dinh_dang AS format,s.gio_bat_dau AS starts,s.gio_ket_thuc AS ends,s.gio_don_xong AS clean_until,s.gia_thuong AS regular_price,s.gia_vip AS vip_price,s.gia_sweetbox AS sweetbox_price,s.trang_thai AS status FROM suat_chieu s JOIN phong_chieu p USING(ma_phong) JOIN phim f USING(ma_phim) JOIN dinh_dang_chieu d USING(ma_dinh_dang) WHERE fn_thuoc_rap($1,p.ma_rap) ORDER BY s.gio_bat_dau DESC LIMIT 250`
  },
  promotions: {
    permission: 'khuyen_mai:quan_ly',
    sql: `SELECT ma_km AS id,ma_code AS code,ten_chuong_trinh AS name,loai_giam AS discount_type,gia_tri_giam AS discount_value,giam_toi_da AS max_discount,gioi_han_luot AS usage_limit,so_luot_da_dung AS used,ngay_bat_dau AS starts,han_su_dung AS ends,trang_thai AS status FROM khuyen_mai WHERE ma_rap_ap_dung IS NULL OR fn_thuoc_rap($1,ma_rap_ap_dung) ORDER BY ma_km DESC LIMIT 200`
  },
  staff: {
    permission: 'nhan_vien:quan_ly',
    sql: `SELECT DISTINCT u.ma_nguoi_dung AS id,u.ho_ten AS name,u.email,u.so_dien_thoai AS phone,u.ma_vai_tro AS role,u.trang_thai AS status,array_agg(a.ma_rap ORDER BY a.ma_rap) AS cinemas,array_agg(r.ten_rap ORDER BY a.ma_rap) AS cinema_names FROM nguoi_dung u JOIN phan_cong_nv a USING(ma_nguoi_dung) JOIN rap_chieu_phim r USING(ma_rap) WHERE fn_thuoc_rap($1,a.ma_rap) AND u.ma_vai_tro IN ('NHAN_VIEN_BAN_VE','QUAN_LY_CA') GROUP BY u.ma_nguoi_dung ORDER BY u.ho_ten`
  },
  schedules: {
    permission: 'nhan_vien:quan_ly',
    sql: `SELECT l.ma_lich_truc AS id,l.ma_rap AS cinema,l.ma_nhan_vien AS staff_id,u.ho_ten AS staff_name,u.ma_vai_tro AS staff_role,to_char(l.ngay_truc,'YYYY-MM-DD') AS work_date,l.ten_ca AS shift,l.vi_tri AS position,l.ghi_chu AS note FROM lich_truc_nv l JOIN nguoi_dung u ON u.ma_nguoi_dung=l.ma_nhan_vien WHERE fn_thuoc_rap($1,l.ma_rap) ORDER BY l.ngay_truc DESC,l.ten_ca LIMIT 200`
  },
  formats: {
    permission: 'lich_chieu:quan_ly',
    sql: `SELECT ma_dinh_dang AS id,ky_hieu AS code,ten_dinh_dang AS name FROM dinh_dang_chieu WHERE fn_co_quyen($1,'lich_chieu:quan_ly') ORDER BY ma_dinh_dang`
  }
};

export class AdminRepository {
  async hasPermission(actor: string, permission: string): Promise<boolean> {
    const result = await pool.query('SELECT fn_co_quyen($1,$2) AS allowed', [actor, permission]);
    return Boolean(result.rows[0]?.allowed);
  }

  list(sql: string, actor: string) {
    return queryRows(sql, [actor]);
  }

  listMoviesWithHidden(actor: string) {
    return queryRows(
      `SELECT ma_phim AS id,ten_phim AS name,slug,thoi_luong AS minutes,phan_loai_tuoi AS rating,mo_ta AS description,ngay_khoi_chieu AS release_date,trang_thai AS status,deleted_at,(deleted_at IS NOT NULL) AS hidden
       FROM phim
       WHERE fn_co_quyen($1,'phim:quan_ly')
       ORDER BY (deleted_at IS NOT NULL) ASC, ma_phim DESC
       LIMIT 250`,
      [actor]
    );
  }

  listSeatsByRoom(actor: string, roomId: string) {
    return queryRows(
      `SELECT g.ma_ghe AS id,g.ma_phong AS room,g.hang_ghe AS row,g.so_ghe AS number,g.ten_ghe AS name,g.loai_ghe AS type,g.dang_hoat_dong AS active,g.pair_seat_id AS pair_id
       FROM ghe g JOIN phong_chieu p USING(ma_phong)
       WHERE g.ma_phong=$2 AND fn_thuoc_rap($1,p.ma_rap)
       ORDER BY g.hang_ghe,g.so_ghe`,
      [actor, roomId]
    );
  }

  async createStaff(actor: string, name: string, email: string, phone: string | null, password: string, cinema: string, role = 'NHAN_VIEN_BAN_VE') {
    return transaction(actor, async db => {
      const r = await db.query(`INSERT INTO nguoi_dung(ma_vai_tro,ho_ten,email,so_dien_thoai,mat_khau_hash)
        SELECT $7,$2,$3,$4,crypt($5,gen_salt('bf')) WHERE fn_thuoc_rap($1,$6)
        RETURNING ma_nguoi_dung AS id`, [actor, name, email, phone || null, password, cinema, role]);
      if (!r.rowCount) return null;
      await db.query('INSERT INTO phan_cong_nv(ma_nguoi_dung,ma_rap) VALUES($1,$2)', [r.rows[0].id, cinema]);
      return r.rows[0];
    });
  }

  async updateStaff(actor: string, staffId: string, status: string, role: string) {
    const r = await transaction(actor, db => db.query(
      `UPDATE nguoi_dung u SET trang_thai=$3,ma_vai_tro=$4 FROM phan_cong_nv a WHERE u.ma_nguoi_dung=$1 AND u.ma_nguoi_dung<>$2 AND a.ma_nguoi_dung=u.ma_nguoi_dung AND fn_thuoc_rap($2,a.ma_rap) AND u.ma_vai_tro IN ('NHAN_VIEN_BAN_VE','QUAN_LY_CA') RETURNING u.ma_nguoi_dung AS id`,
      [staffId, actor, status, role]
    ));
    return r.rowCount ? r.rows[0] : null;
  }

  async createSchedule(actor: string, cinema: string, staffId: string, workDate: string, shift: string, position: string, note: string | null) {
    const r = await transaction(actor, db => db.query(
      `INSERT INTO lich_truc_nv(ma_rap,ma_nhan_vien,ngay_truc,ten_ca,vi_tri,nguoi_xep_lich,ghi_chu)
       SELECT $2,$3,$4::date,$5,$6,$1,$7
       WHERE fn_thuoc_rap($1,$2) AND EXISTS (
         SELECT 1 FROM phan_cong_nv pc JOIN nguoi_dung u USING(ma_nguoi_dung)
         WHERE pc.ma_nguoi_dung=$3 AND pc.ma_rap=$2 AND u.ma_vai_tro IN ('NHAN_VIEN_BAN_VE','QUAN_LY_CA')
       )
       RETURNING ma_lich_truc AS id`,
      [actor, cinema, staffId, workDate, shift, position, note || null]
    ));
    return r.rowCount ? r.rows[0] : null;
  }

  async deleteSchedule(actor: string, scheduleId: string) {
    const r = await transaction(actor, db => db.query(
      `DELETE FROM lich_truc_nv WHERE ma_lich_truc=$1 AND fn_thuoc_rap($2,ma_rap) RETURNING ma_lich_truc AS id`,
      [scheduleId, actor]
    ));
    return r.rowCount ? r.rows[0] : null;
  }

  async updateSeat(actor: string, seatId: string, active: boolean | null, type: string | null) {
    return transaction(actor, async db => {
      const check = await db.query(
        `SELECT g.ma_ghe,g.loai_ghe,g.pair_seat_id FROM ghe g JOIN phong_chieu p USING(ma_phong)
         WHERE g.ma_ghe=$1 AND fn_thuoc_rap($2,p.ma_rap)
           AND NOT EXISTS(
             SELECT 1 FROM ghe_theo_suat x JOIN suat_chieu s USING(ma_suat)
             WHERE x.ma_ghe=g.ma_ghe AND x.trang_thai IN ('DANG_GIU','DA_BAN')
               AND s.gio_ket_thuc>now() AND s.trang_thai<>'DA_HUY'
           )
         FOR UPDATE OF g`,
        [seatId, actor]
      );
      if (!check.rowCount) return null;
      const cur = check.rows[0];
      if (type && type !== 'SWEETBOX' && cur.pair_seat_id) {
        await db.query('UPDATE ghe SET pair_seat_id=NULL WHERE ma_ghe IN ($1,$2)', [cur.ma_ghe, cur.pair_seat_id]);
      }
      const r = await db.query(
        `UPDATE ghe SET dang_hoat_dong=coalesce($2,dang_hoat_dong),loai_ghe=coalesce($3,loai_ghe)
         WHERE ma_ghe=$1
         RETURNING ma_ghe AS id,ten_ghe AS name,loai_ghe AS type,dang_hoat_dong AS active`,
        [seatId, active, type]
      );
      return r.rowCount ? r.rows[0] : null;
    });
  }

  async batchUpdateSeats(actor: string, seatIds: string[], active: boolean | null, type: string | null) {
    return transaction(actor, async db => {
      const ids = seatIds.map(Number);
      const editable = await db.query(
        `SELECT g.ma_ghe,g.ma_phong,g.hang_ghe,g.so_ghe,g.loai_ghe,g.pair_seat_id
         FROM ghe g JOIN phong_chieu p USING(ma_phong)
         WHERE g.ma_ghe = ANY($1::int[]) AND fn_thuoc_rap($2,p.ma_rap)
           AND NOT EXISTS(
             SELECT 1 FROM ghe_theo_suat x JOIN suat_chieu s USING(ma_suat)
             WHERE x.ma_ghe=g.ma_ghe AND x.trang_thai IN ('DANG_GIU','DA_BAN')
               AND s.gio_ket_thuc>now() AND s.trang_thai<>'DA_HUY'
           )
         ORDER BY g.ma_phong,g.hang_ghe,g.so_ghe
         FOR UPDATE OF g`,
        [ids, actor]
      );
      const editIds = editable.rows.map(r => Number(r.ma_ghe));
      if (!editIds.length) {
        return { updated: 0, skipped: ids.length };
      }

      if (type && type !== 'SWEETBOX') {
        await db.query(
          `UPDATE ghe SET pair_seat_id=NULL
           WHERE ma_ghe = ANY($1::int[]) OR pair_seat_id = ANY($1::int[])`,
          [editIds]
        );
      }

      await db.query(
        `UPDATE ghe
         SET dang_hoat_dong = coalesce($2, dang_hoat_dong),
             loai_ghe = coalesce($3, loai_ghe)
         WHERE ma_ghe = ANY($1::int[])`,
        [editIds, active, type]
      );

      // Nếu chuyển sang SWEETBOX, tự ghép cặp các ghế liền kề trong cùng phòng & cùng hàng
      if (type === 'SWEETBOX') {
        await db.query(
          `UPDATE ghe SET pair_seat_id=NULL
           WHERE ma_ghe = ANY($1::int[]) OR pair_seat_id = ANY($1::int[])`,
          [editIds]
        );
        const byRow = new Map<string, Array<{ ma_ghe: number; so_ghe: number }>>();
        for (const r of editable.rows) {
          const key = `${r.ma_phong}:${r.hang_ghe}`;
          if (!byRow.has(key)) byRow.set(key, []);
          byRow.get(key)!.push({ ma_ghe: Number(r.ma_ghe), so_ghe: Number(r.so_ghe) });
        }
        for (const list of byRow.values()) {
          list.sort((a, b) => a.so_ghe - b.so_ghe);
          for (let i = 0; i + 1 < list.length; ) {
            if (list[i + 1].so_ghe === list[i].so_ghe + 1) {
              await db.query('UPDATE ghe SET pair_seat_id=$2 WHERE ma_ghe=$1', [list[i].ma_ghe, list[i + 1].ma_ghe]);
              await db.query('UPDATE ghe SET pair_seat_id=$2 WHERE ma_ghe=$1', [list[i + 1].ma_ghe, list[i].ma_ghe]);
              i += 2;
            } else {
              i += 1;
            }
          }
        }
      }

      return { updated: editIds.length, skipped: ids.length - editIds.length };
    });
  }

  async batchDeleteSeats(actor: string, seatIds: string[]) {
    return transaction(actor, async db => {
      const ids = seatIds.map(Number);
      const deletable = await db.query(
        `SELECT g.ma_ghe FROM ghe g JOIN phong_chieu p USING(ma_phong)
         WHERE g.ma_ghe = ANY($1::int[]) AND fn_thuoc_rap($2,p.ma_rap)
           AND NOT EXISTS(SELECT 1 FROM ve_dien_tu v WHERE v.ma_ghe=g.ma_ghe)
           AND NOT EXISTS(SELECT 1 FROM ghe_theo_suat gs WHERE gs.ma_ghe=g.ma_ghe AND gs.trang_thai IN ('DANG_GIU','DA_BAN'))
           AND NOT EXISTS(SELECT 1 FROM ghe_theo_suat gs JOIN suat_chieu s USING(ma_suat) WHERE gs.ma_ghe=g.ma_ghe AND s.gio_ket_thuc<=now())
         FOR UPDATE OF g`,
        [ids, actor]
      );
      const delIds = deletable.rows.map(r => Number(r.ma_ghe));
      if (!delIds.length) {
        return { deleted: 0, skipped: ids.length };
      }
      await db.query(
        `UPDATE ghe SET pair_seat_id=NULL WHERE ma_ghe = ANY($1::int[]) OR pair_seat_id = ANY($1::int[])`,
        [delIds]
      );
      await db.query("DELETE FROM ghe_theo_suat WHERE ma_ghe = ANY($1::int[]) AND trang_thai IN ('TRONG','BAO_TRI')", [delIds]);
      await db.query('DELETE FROM ghe WHERE ma_ghe = ANY($1::int[])', [delIds]);
      return { deleted: delIds.length, skipped: ids.length - delIds.length };
    });
  }

  async deleteSeat(actor: string, seatId: string) {
    return transaction(actor, async db => {
      const owned = await db.query(
        `SELECT g.ma_ghe,g.pair_seat_id FROM ghe g JOIN phong_chieu p USING(ma_phong)
         WHERE g.ma_ghe=$1 AND fn_thuoc_rap($2,p.ma_rap) FOR UPDATE OF g`,
        [seatId, actor]
      );
      if (!owned.rowCount) return { status: 'NOT_FOUND' as const };
      const hasHistory = await db.query(
        `SELECT 1 FROM ve_dien_tu WHERE ma_ghe=$1
         UNION ALL
         SELECT 1 FROM ghe_theo_suat WHERE ma_ghe=$1 AND trang_thai IN ('DANG_GIU','DA_BAN')
         LIMIT 1`,
        [seatId]
      );
      if (hasHistory.rowCount) return { status: 'IN_USE' as const };
      const hasPastScreening = await db.query(
        `SELECT 1 FROM ghe_theo_suat gs JOIN suat_chieu s USING(ma_suat)
         WHERE gs.ma_ghe=$1 AND s.gio_ket_thuc<=now() LIMIT 1`,
        [seatId]
      );
      if (hasPastScreening.rowCount) return { status: 'IN_USE' as const };
      if (owned.rows[0].pair_seat_id) {
        await db.query('UPDATE ghe SET pair_seat_id=NULL WHERE ma_ghe IN ($1,$2)', [seatId, owned.rows[0].pair_seat_id]);
      }
      await db.query("DELETE FROM ghe_theo_suat WHERE ma_ghe=$1 AND trang_thai IN ('TRONG','BAO_TRI')", [seatId]);
      const del = await db.query('DELETE FROM ghe WHERE ma_ghe=$1 RETURNING ma_ghe AS id,ten_ghe AS name', [seatId]);
      return { status: 'DELETED' as const, row: del.rows[0] };
    });
  }

  async bulkGenerateSeats(
    actor: string,
    roomId: string,
    rowsCount: number,
    colsCount: number,
    vipRows: string[],
    sweetboxLastRow: boolean,
    maxSeats?: number
  ) {
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    return transaction(actor, async db => {
      const roomRes = await db.query(
        'SELECT ma_phong,suc_chua FROM phong_chieu WHERE ma_phong=$1 AND fn_thuoc_rap($2,ma_rap) FOR UPDATE',
        [roomId, actor]
      );
      if (!roomRes.rowCount) return null;
      const vipSet = new Set(vipRows.map(r => r.toUpperCase()));
      let created = 0;
      const limit = maxSeats && Number.isInteger(maxSeats) && maxSeats > 0 ? maxSeats : rowsCount * colsCount;
      const lastRowLabel = letters[rowsCount - 1];
      const sweetboxSeats: number[] = [];

      outer: for (let r = 0; r < rowsCount; r++) {
        const rowLabel = letters[r];
        const isSweetbox = sweetboxLastRow && rowLabel === lastRowLabel && colsCount >= 2;
        const seatType = isSweetbox ? 'SWEETBOX' : vipSet.has(rowLabel) ? 'VIP' : 'THUONG';
        const effectiveCols = isSweetbox && colsCount % 2 === 1 ? colsCount - 1 : colsCount;
        for (let c = 1; c <= effectiveCols; c++) {
          if (created >= limit) break outer;
          const ins = await db.query(
            `INSERT INTO ghe(ma_phong,hang_ghe,so_ghe,loai_ghe,dang_hoat_dong,pos_x,pos_y)
             VALUES($1,$2,$3::smallint,$4,true,$3::int,$5::int)
             ON CONFLICT (ma_phong,hang_ghe,so_ghe) DO NOTHING
             RETURNING ma_ghe`,
            [roomId, rowLabel, c, seatType, r + 1]
          );
          if (ins.rowCount) {
            created++;
            if (isSweetbox) sweetboxSeats.push(ins.rows[0].ma_ghe);
          }
        }
      }

      // Pair adjacent Sweetbox seats
      if (sweetboxLastRow && colsCount >= 2) {
        const sb = await db.query(
          `SELECT ma_ghe,so_ghe FROM ghe WHERE ma_phong=$1 AND hang_ghe=$2 AND loai_ghe='SWEETBOX' ORDER BY so_ghe`,
          [roomId, lastRowLabel]
        );
        for (let i = 0; i + 1 < sb.rows.length; i += 2) {
          const a = sb.rows[i];
          const b = sb.rows[i + 1];
          if (Number(b.so_ghe) === Number(a.so_ghe) + 1) {
            await db.query('UPDATE ghe SET pair_seat_id=$2 WHERE ma_ghe=$1 AND pair_seat_id IS NULL', [a.ma_ghe, b.ma_ghe]);
            await db.query('UPDATE ghe SET pair_seat_id=$2 WHERE ma_ghe=$1 AND pair_seat_id IS NULL', [b.ma_ghe, a.ma_ghe]);
          }
        }
      }

      const countRes = await db.query('SELECT count(*)::int AS total FROM ghe WHERE ma_phong=$1', [roomId]);
      const total = Number(countRes.rows[0].total);
      const nextCapacity = Math.max(Number(roomRes.rows[0].suc_chua), total);
      if (nextCapacity !== Number(roomRes.rows[0].suc_chua)) {
        await db.query('UPDATE phong_chieu SET suc_chua=$2 WHERE ma_phong=$1', [roomId, nextCapacity]);
      }

      // Sync newly added seats into future open/draft screenings of this room
      if (created > 0) {
        await db.query(
          `INSERT INTO ghe_theo_suat(ma_suat,ma_ghe,trang_thai,gia_ban)
           SELECT s.ma_suat,g.ma_ghe,'TRONG',
             CASE g.loai_ghe WHEN 'VIP' THEN s.gia_vip WHEN 'SWEETBOX' THEN s.gia_sweetbox ELSE s.gia_thuong END
           FROM suat_chieu s
           JOIN ghe g ON g.ma_phong=s.ma_phong
           WHERE s.ma_phong=$1 AND s.gio_bat_dau>now() AND s.trang_thai IN ('NHAP','MO_BAN') AND g.dang_hoat_dong
           ON CONFLICT DO NOTHING`,
          [roomId]
        );
      }

      return { created, total, capacity: nextCapacity };
    });
  }

  async createSeat(actor: string, room: string, row: string, number: number, type: string) {
    return transaction(actor, async db => {
      const r = await db.query(`INSERT INTO ghe(ma_phong,hang_ghe,so_ghe,loai_ghe)
        SELECT $2,$3,$4,$5 FROM phong_chieu p WHERE p.ma_phong=$2 AND fn_thuoc_rap($1,p.ma_rap)
        AND (SELECT count(*) FROM ghe WHERE ma_phong=$2)<p.suc_chua RETURNING ma_ghe AS id,ten_ghe AS name`, [actor, room, row, number, type]);
      if (!r.rowCount) return null;
      await db.query(
        `INSERT INTO ghe_theo_suat(ma_suat,ma_ghe,trang_thai,gia_ban)
         SELECT s.ma_suat,$2,'TRONG',
           CASE $3 WHEN 'VIP' THEN s.gia_vip WHEN 'SWEETBOX' THEN s.gia_sweetbox ELSE s.gia_thuong END
         FROM suat_chieu s
         WHERE s.ma_phong=$1 AND s.gio_bat_dau>now() AND s.trang_thai IN ('NHAP','MO_BAN')
         ON CONFLICT DO NOTHING`,
        [room, r.rows[0].id, type]
      );
      return r.rows[0];
    });
  }

  async createMovie(actor: string, name: string, slug: string, minutes: number, rating: string, description: string | null, release: string) {
    return transaction(actor, async db => {
      const r = await db.query(`INSERT INTO phim(ten_phim,slug,thoi_luong,phan_loai_tuoi,mo_ta,ngay_khoi_chieu,trang_thai)
        VALUES($1,$2,$3,$4,$5,$6::date,'SAP_CHIEU') RETURNING ma_phim AS id`, [name, slug, minutes, rating, description, release]);
      const movieId = r.rows[0].id;
      await db.query(
        'INSERT INTO phim_dinh_dang(ma_phim,ma_dinh_dang) SELECT $1,ma_dinh_dang FROM dinh_dang_chieu ON CONFLICT DO NOTHING',
        [movieId]
      );
      return r.rows[0];
    });
  }

  async updateMovie(
    actor: string,
    movieId: string,
    status: string,
    name: string | null,
    slug: string | null,
    minutes: number | null,
    rating: string | null,
    release: string | null,
    description: string | null
  ) {
    const r = await transaction(actor, db => db.query(
      `UPDATE phim SET trang_thai=$2,ten_phim=coalesce($3,ten_phim),slug=coalesce($4,slug),thoi_luong=coalesce($5,thoi_luong),phan_loai_tuoi=coalesce($6,phan_loai_tuoi),ngay_khoi_chieu=coalesce($7::date,ngay_khoi_chieu),mo_ta=coalesce($8,mo_ta) WHERE ma_phim=$1 AND deleted_at IS NULL RETURNING ma_phim AS id`,
      [movieId, status, name, slug, minutes, rating, release, description]
    ));
    return r.rowCount ? r.rows[0] : null;
  }

  async deleteMovie(actor: string, movieId: string) {
    const r = await transaction(actor, db => db.query(
      "UPDATE phim SET deleted_at=now(),trang_thai='NGUNG_CHIEU' WHERE ma_phim=$1 AND NOT EXISTS(SELECT FROM suat_chieu WHERE ma_phim=$1 AND gio_bat_dau>now() AND trang_thai<>'DA_HUY') RETURNING ma_phim AS id",
      [movieId]
    ));
    return r.rowCount ? r.rows[0] : null;
  }

  async restoreMovie(actor: string, movieId: string, status: string) {
    const r = await transaction(actor, db => db.query(
      'UPDATE phim SET deleted_at=NULL,trang_thai=$2 WHERE ma_phim=$1 AND deleted_at IS NOT NULL RETURNING ma_phim AS id,trang_thai AS status',
      [movieId, status]
    ));
    return r.rowCount ? r.rows[0] : null;
  }

  async createRoom(actor: string, cinema: string, name: string, type: string, capacity: number) {
    const r = await transaction(actor, db => db.query(`INSERT INTO phong_chieu(ma_rap,ten_phong,loai_phong,suc_chua)
      SELECT $2,$3,$4,$5 WHERE fn_thuoc_rap($1,$2) RETURNING ma_phong AS id`, [actor, cinema, name, type, capacity]));
    return r.rowCount ? r.rows[0] : null;
  }

  async deleteRoom(actor: string, roomId: string) {
    const r = await transaction(actor, db => db.query(
      `DELETE FROM phong_chieu p
       WHERE p.ma_phong=$1 AND fn_thuoc_rap($2,p.ma_rap)
         AND NOT EXISTS(SELECT 1 FROM suat_chieu s WHERE s.ma_phong=p.ma_phong)
       RETURNING p.ma_phong AS id,p.ten_phong AS name`,
      [roomId, actor]
    ));
    return r.rowCount ? r.rows[0] : null;
  }

  async updateRoom(actor: string, roomId: string, active: boolean | null, name: string | null, type: string | null, capacity: number | null) {
    return transaction(actor, async db => {
      const found = await db.query(
        'SELECT ma_phong,(SELECT count(*)::int FROM ghe WHERE ma_phong=$1) AS seat_count FROM phong_chieu WHERE ma_phong=$1 AND fn_thuoc_rap($2,ma_rap) FOR UPDATE',
        [roomId, actor]
      );
      if (!found.rowCount) return { status: 'NOT_FOUND' as const };
      if (capacity !== null && capacity < Number(found.rows[0].seat_count)) {
        return { status: 'CAPACITY_TOO_SMALL' as const };
      }
      const r = await db.query(
        `UPDATE phong_chieu SET dang_hoat_dong=coalesce($2,dang_hoat_dong),ten_phong=coalesce($3,ten_phong),loai_phong=coalesce($4,loai_phong),suc_chua=coalesce($5,suc_chua) WHERE ma_phong=$1 RETURNING ma_phong AS id`,
        [roomId, active, name, type, capacity]
      );
      return { status: 'OK' as const, row: r.rows[0] };
    });
  }

  async updatePromotion(actor: string, promoId: string, status: string, name: string | null, value: number | null, limit: number | null) {
    return transaction(actor, async db => {
      const found = await db.query(
        'SELECT ma_km,loai_giam FROM khuyen_mai WHERE ma_km=$1 AND (ma_rap_ap_dung IS NULL OR fn_thuoc_rap($2,ma_rap_ap_dung)) FOR UPDATE',
        [promoId, actor]
      );
      if (!found.rowCount) return { status: 'NOT_FOUND' as const };
      if (found.rows[0].loai_giam === 'PHAN_TRAM' && value !== null && value > 100) {
        return { status: 'PERCENT_OVER_100' as const };
      }
      const r = await db.query(
        'UPDATE khuyen_mai SET trang_thai=$2,ten_chuong_trinh=coalesce($3,ten_chuong_trinh),gia_tri_giam=coalesce($4,gia_tri_giam),gioi_han_luot=greatest(coalesce($5,gioi_han_luot),so_luot_da_dung) WHERE ma_km=$1 RETURNING ma_km AS id',
        [promoId, status, name, value, limit]
      );
      return { status: 'OK' as const, row: r.rows[0] };
    });
  }

  async createPromotion(actor: string, code: string, name: string, kind: string, value: number, limit: number, starts: string, ends: string) {
    const r = await transaction(actor, db => db.query(`INSERT INTO khuyen_mai(ma_code,ten_chuong_trinh,loai_giam,gia_tri_giam,gioi_han_luot,ngay_bat_dau,han_su_dung,ma_rap_ap_dung)
      SELECT $2,$3,$4,$5,$6,$7::timestamptz,$8::timestamptz,a.ma_rap FROM phan_cong_nv a WHERE a.ma_nguoi_dung=$1 ORDER BY a.ma_rap LIMIT 1 RETURNING ma_km AS id`, [actor, code, name, kind, value, limit, starts, ends]));
    return r.rows[0];
  }

  async createScreening(actor: string, room: string, movie: string, format: string, starts: string, ends: string, clean: string, prices: number[], language: string) {
    return transaction(actor, async db => {
      const check = await db.query(
        `SELECT p.loai_phong, d.ky_hieu, d.ten_dinh_dang
         FROM phong_chieu p
         CROSS JOIN dinh_dang_chieu d
         WHERE p.ma_phong=$2 AND fn_thuoc_rap($1,p.ma_rap) AND p.dang_hoat_dong
           AND d.ma_dinh_dang=$4
           AND EXISTS(SELECT 1 FROM phim WHERE ma_phim=$3 AND deleted_at IS NULL)`,
        [actor, room, movie, format]
      );
      if (!check.rowCount) return { status: 'FORBIDDEN' as const };
      const roomType = String(check.rows[0].loai_phong || '').toUpperCase();
      const fmtText = `${check.rows[0].ky_hieu || ''} ${check.rows[0].ten_dinh_dang || ''}`.toUpperCase();
      if ((fmtText.includes('IMAX') && roomType !== 'IMAX') || (fmtText.includes('4DX') && roomType !== '4DX')) {
        return { status: 'INCOMPATIBLE_FORMAT' as const };
      }
      const r = await db.query(
        `INSERT INTO suat_chieu(ma_phim,ma_phong,ma_dinh_dang,gio_bat_dau,gio_ket_thuc,gio_don_xong,gia_thuong,gia_vip,gia_sweetbox,ma_nguoi_tao,language_mode)
         VALUES($3,$2,$4,$5::timestamptz,$6::timestamptz,$7::timestamptz,$8,$9,$10,$1,$11)
         RETURNING ma_suat AS id`,
        [actor, room, movie, format, starts, ends, clean, ...prices, language]
      );
      return { status: 'OK' as const, row: r.rows[0] };
    });
  }

  async updateScreening(actor: string, screeningId: string, status: string, start: string | null, end: string | null, clean: string | null, price: (number | null)[]) {
    const r = await transaction(actor, db => db.query(
      `UPDATE suat_chieu s SET trang_thai=$3,gio_bat_dau=coalesce($4::timestamptz,gio_bat_dau),gio_ket_thuc=coalesce($5::timestamptz,gio_ket_thuc),gio_don_xong=coalesce($6::timestamptz,gio_don_xong),gia_thuong=coalesce($7,gia_thuong),gia_vip=coalesce($8,gia_vip),gia_sweetbox=coalesce($9,gia_sweetbox) FROM phong_chieu p WHERE s.ma_suat=$1 AND p.ma_phong=s.ma_phong AND fn_thuoc_rap($2,p.ma_rap) RETURNING s.ma_suat AS id,s.gio_bat_dau AS starts,s.gio_ket_thuc AS ends,s.gio_don_xong AS clean_until,s.trang_thai AS status`,
      [screeningId, actor, status, start, end, clean, ...price]
    ));
    return r.rowCount ? r.rows[0] : null;
  }

  async cancelScreening(actor: string, screeningId: string, reason: string) {
    return transaction(actor, async db => {
      await db.query('SELECT fn_huy_suat($1::bigint,$2::bigint,$3)', [screeningId, actor, reason]);
      return { id: screeningId, status: 'DA_HUY' };
    });
  }
}
