ALTER TYPE "public"."issue_status" ADD VALUE 'Duplicate';--> statement-breakpoint
ALTER TYPE "public"."issue_status" ADD VALUE 'Canceled';--> statement-breakpoint

-- Keep existing local placements and column order when a custom name is reserved.
DO $$
DECLARE
  board record;
  column_name text;
  column_index integer;
  replacement text;
  suffix integer;
  columns jsonb;
BEGIN
  FOR board IN SELECT id, board_statuses FROM projects WHERE board_statuses IS NOT NULL LOOP
    columns := board.board_statuses;
    FOR column_name, column_index IN
      SELECT name, ordinal::integer - 1
      FROM jsonb_array_elements_text(columns) WITH ORDINALITY AS source(name, ordinal)
      WHERE lower(name) IN ('duplicate', 'canceled')
    LOOP
      replacement := column_name || ' (project)';
      suffix := 1;
      WHILE EXISTS (SELECT FROM jsonb_array_elements_text(columns) AS names(name) WHERE lower(name) = lower(replacement)) LOOP
        suffix := suffix + 1;
        replacement := column_name || ' (project ' || suffix || ')';
      END LOOP;
      columns := jsonb_set(columns, ARRAY[column_index::text], to_jsonb(replacement));
      UPDATE project_issue_statuses SET status = replacement WHERE project_id = board.id AND status = column_name;
    END LOOP;
    IF columns <> board.board_statuses THEN
      UPDATE projects SET board_statuses = columns, version = version + 1 WHERE id = board.id;
    END IF;
  END LOOP;
END $$;
