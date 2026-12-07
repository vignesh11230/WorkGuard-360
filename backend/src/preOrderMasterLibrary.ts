
import { Router } from 'express';
import { pool } from './db';
import {
  authenticateToken,
  requireRole
} from './authMiddleware';

const router = Router();

router.use(authenticateToken);
router.use(requireRole('admin'));

router.get('/', async (req, res) => {
  try {
    const search =
      typeof req.query.search === 'string'
        ? req.query.search.trim().slice(0, 200)
        : '';

    const status =
      typeof req.query.status === 'string'
        ? req.query.status
        : 'all';

    if (
      !['all', 'ready_for_po', 'archived'].includes(status)
    ) {
      res.status(400).json({
        message: 'Invalid master status'
      });
      return;
    }

    const result = await pool.query(`
      SELECT *
      FROM public.pre_order_master_library
      WHERE (
        $1 = ''
        OR customer ILIKE '%' || $1 || '%'
        OR product ILIKE '%' || $1 || '%'
        OR request_number ILIKE '%' || $1 || '%'
      )
      AND (
        $2 = 'all'
        OR master_status = $2
      )
      ORDER BY filed_at DESC, master_id DESC
    `, [search, status]);

    res.json(result.rows);

  } catch (error) {
    console.error('Master Library error:', error);

    res.status(500).json({
      message: 'Unable to load Master Library'
    });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const id = req.params.id;

    if (!/^\d+$/.test(id)) {
      res.status(400).json({
        message: 'Invalid master ID'
      });
      return;
    }

    const result = await pool.query(`
      SELECT *
      FROM public.pre_order_master_library
      WHERE master_id = $1
    `, [id]);

    if (!result.rows.length) {
      res.status(404).json({
        message: 'Master record not found'
      });
      return;
    }

    res.json(result.rows[0]);

  } catch (error) {
    console.error('Master detail error:', error);

    res.status(500).json({
      message: 'Unable to load master record'
    });
  }
});

export default router;
