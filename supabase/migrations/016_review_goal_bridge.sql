-- ============================================================
-- learniny-system: Review → Goal bridge
-- 错题完整复习通过后，原子推进节点掌握度与间隔复习队列。
-- ============================================================

CREATE OR REPLACE FUNCTION public.record_review_goal_progress(
  p_user_id TEXT,
  p_node_id TEXT,
  p_mastery_delta REAL DEFAULT 0.1,
  p_now TIMESTAMPTZ DEFAULT NOW()
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  current_mastery REAL := 0;
  current_reviews INTEGER := 0;
  next_mastery REAL;
  next_status TEXT;
  queue_id TEXT;
  queue_interval INTEGER;
  queue_repetitions INTEGER;
  queue_due_at TIMESTAMPTZ;
BEGIN
  IF NULLIF(BTRIM(p_user_id), '') IS NULL OR NULLIF(BTRIM(p_node_id), '') IS NULL THEN
    RAISE EXCEPTION 'user_id and node_id are required';
  END IF;

  IF p_mastery_delta IS NULL OR p_mastery_delta <= 0 THEN
    RAISE EXCEPTION 'mastery_delta must be greater than zero';
  END IF;

  -- 先建立占位行，再锁定它；这样并发的首次复习也会串行计算增量。
  INSERT INTO public.node_mastery (
    user_id, node_id, mastery, reviews_completed, status, updated_at
  ) VALUES (
    p_user_id, p_node_id, 0, 0, 'next', p_now
  )
  ON CONFLICT (user_id, node_id) DO NOTHING;

  SELECT COALESCE(m.mastery, 0), COALESCE(m.reviews_completed, 0)
    INTO current_mastery, current_reviews
    FROM public.node_mastery AS m
   WHERE m.user_id = p_user_id
     AND m.node_id = p_node_id
   FOR UPDATE;

  -- SELECT INTO 在没有匹配行时会把目标变量置为 NULL；首次复习应从 0 开始。
  current_mastery := COALESCE(current_mastery, 0);
  current_reviews := COALESCE(current_reviews, 0);

  next_mastery := ROUND(
    LEAST(1::REAL, GREATEST(0::REAL, current_mastery + p_mastery_delta))::NUMERIC,
    2
  )::REAL;
  next_status := CASE WHEN next_mastery >= 0.8 THEN 'explored' ELSE 'next' END;

  INSERT INTO public.node_mastery (
    user_id, node_id, mastery, reviews_completed, status, updated_at
  ) VALUES (
    p_user_id, p_node_id, next_mastery, current_reviews + 1, next_status, p_now
  )
  ON CONFLICT (user_id, node_id) DO UPDATE SET
    mastery = EXCLUDED.mastery,
    reviews_completed = EXCLUDED.reviews_completed,
    status = EXCLUDED.status,
    updated_at = EXCLUDED.updated_at;

  SELECT q.id, COALESCE(q.interval_days, 1), COALESCE(q.repetitions, 0)
    INTO queue_id, queue_interval, queue_repetitions
    FROM public.review_queue AS q
   WHERE q.user_id = p_user_id
     AND q.node_id = p_node_id
   ORDER BY q.created_at ASC, q.id ASC
   LIMIT 1
   FOR UPDATE;

  IF queue_id IS NULL THEN
    queue_interval := 1;
    queue_repetitions := 0;
    queue_due_at := p_now + MAKE_INTERVAL(days => queue_interval);

    INSERT INTO public.review_queue (
      user_id, node_id, due_at, interval_days, repetitions, last_reviewed_at
    ) VALUES (
      p_user_id, p_node_id, queue_due_at, queue_interval, queue_repetitions, NULL
    )
    RETURNING id INTO queue_id;
  ELSE
    queue_interval := CASE queue_interval
      WHEN 1 THEN 3
      WHEN 3 THEN 7
      WHEN 7 THEN 14
      ELSE 14
    END;
    queue_repetitions := queue_repetitions + 1;
    queue_due_at := p_now + MAKE_INTERVAL(days => queue_interval);

    UPDATE public.review_queue
       SET due_at = queue_due_at,
           interval_days = queue_interval,
           repetitions = queue_repetitions,
           last_reviewed_at = p_now
     WHERE id = queue_id
       AND user_id = p_user_id;
  END IF;

  RETURN JSONB_BUILD_OBJECT(
    'node_id', p_node_id,
    'mastery', next_mastery,
    'reviews_completed', current_reviews + 1,
    'status', next_status,
    'queue_interval_days', queue_interval,
    'queue_repetitions', queue_repetitions,
    'queue_due_at', queue_due_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_review_goal_progress(TEXT, TEXT, REAL, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_review_goal_progress(TEXT, TEXT, REAL, TIMESTAMPTZ) TO service_role;
