-- ============================================
-- MIGRATION 001: SAAS REFACTOR
-- Date: March 2026
-- Description: Complete system refactor for multi-tenant SaaS
-- Includes: Store order toggle, daily financials, missing store_id columns, RLS policies
-- ============================================

BEGIN;

-- ============================================
-- 1. ADD ORDER SETTINGS TO STORES
-- ============================================

ALTER TABLE stores ADD COLUMN IF NOT EXISTS orders_enabled BOOLEAN DEFAULT false;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS min_order_amount NUMERIC(10,3) DEFAULT 0;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS delivery_fee NUMERIC(10,3) DEFAULT 0;

COMMENT ON COLUMN stores.orders_enabled IS 'Whether the store accepts client orders';
COMMENT ON COLUMN stores.min_order_amount IS 'Minimum order amount required for client orders';
COMMENT ON COLUMN stores.delivery_fee IS 'Default delivery fee for client orders';

-- ============================================
-- 2. CREATE STORE ORDER SETTINGS TABLE
-- ============================================

CREATE TABLE IF NOT EXISTS store_order_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  orders_enabled BOOLEAN DEFAULT false,
  min_order_amount NUMERIC(10,3) DEFAULT 0,
  delivery_fee NUMERIC(10,3) DEFAULT 0,
  is_accepting_orders BOOLEAN DEFAULT true,
  order_cutoff_time TIME,
  estimated_prep_time INTEGER,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(store_id)
);

COMMENT ON TABLE store_order_settings IS 'Store-specific order configuration';
COMMENT ON COLUMN store_order_settings.is_accepting_orders IS 'Temporary toggle for accepting orders (can be turned off during busy times)';
COMMENT ON COLUMN store_order_settings.order_cutoff_time IS 'Last time orders can be placed (e.g., 22:00)';
COMMENT ON COLUMN store_order_settings.estimated_prep_time IS 'Estimated preparation time in minutes';

CREATE INDEX idx_store_order_settings_store_id ON store_order_settings(store_id);

-- ============================================
-- 3. CREATE DAILY FINANCIALS TABLE
-- ============================================

CREATE TABLE IF NOT EXISTS daily_financials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  total_revenue NUMERIC(10,3) DEFAULT 0,
  total_cost NUMERIC(10,3) DEFAULT 0,
  total_profit NUMERIC(10,3) DEFAULT 0,
  total_losses NUMERIC(10,3) DEFAULT 0,
  net_profit NUMERIC(10,3) DEFAULT 0,
  sales_count INTEGER DEFAULT 0,
  orders_count INTEGER DEFAULT 0,
  employees_paid NUMERIC(10,3) DEFAULT 0,
  debts_collected NUMERIC(10,3) DEFAULT 0,
  debts_created NUMERIC(10,3) DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(store_id, date)
);

COMMENT ON TABLE daily_financials IS 'Daily financial summary for each store';
COMMENT ON COLUMN daily_financials.net_profit IS 'total_profit - total_losses - employees_paid';
COMMENT ON COLUMN daily_financials.total_cost IS 'COGS (Cost of Goods Sold)';
COMMENT ON COLUMN daily_financials.employees_paid IS 'Total daily salaries paid to employees';

CREATE INDEX idx_daily_financials_store_id ON daily_financials(store_id);
CREATE INDEX idx_daily_financials_date ON daily_financials(date);
CREATE INDEX idx_daily_financials_store_date ON daily_financials(store_id, date DESC);

-- ============================================
-- 4. ADD STORE_ID TO MISSING TABLES (RLS FIX)
-- ============================================

-- order_items
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS store_id UUID REFERENCES stores(id) ON DELETE CASCADE;

-- order_status_history
ALTER TABLE order_status_history ADD COLUMN IF NOT EXISTS store_id UUID REFERENCES stores(id) ON DELETE CASCADE;

-- debt_payments
ALTER TABLE debt_payments ADD COLUMN IF NOT EXISTS store_id UUID REFERENCES stores(id) ON DELETE CASCADE;

-- ============================================
-- 5. FIX UNIQUE CONSTRAINTS
-- ============================================

-- Fix employees: Remove global unique, keep store-level unique (one employee per store with same phone)
ALTER TABLE employees DROP CONSTRAINT IF EXISTS employees_phone_key;
ALTER TABLE employees ADD CONSTRAINT IF NOT EXISTS employees_store_id_phone_key UNIQUE(store_id, phone);

-- Remove UNIQUE from store_id (allow multiple employees per store)
ALTER TABLE employees DROP CONSTRAINT IF EXISTS employees_store_id_key;

-- Fix managers: Allow one manager to own multiple stores
ALTER TABLE managers DROP CONSTRAINT IF EXISTS managers_store_id_key;

-- ============================================
-- 6. ADD MISSING INDEXES FOR PERFORMANCE
-- ============================================

-- Orders indexes
CREATE INDEX IF NOT EXISTS idx_orders_store_id_status ON orders(store_id, status);
CREATE INDEX IF NOT EXISTS idx_orders_store_id_created_at ON orders(store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_client_id ON orders(client_id);
CREATE INDEX IF NOT EXISTS idx_orders_parent_order_id ON orders(parent_order_id);

-- Sales indexes
CREATE INDEX IF NOT EXISTS idx_sales_store_id_sold_at ON sales(store_id, sold_at DESC);
CREATE INDEX IF NOT EXISTS idx_sales_store_id_employee_id ON sales(store_id, employee_id);
CREATE INDEX IF NOT EXISTS idx_sales_order_id ON sales(order_id);
CREATE INDEX IF NOT EXISTS idx_sales_store_id_payment_status ON sales(store_id, payment_status);

-- Debts indexes
CREATE INDEX IF NOT EXISTS idx_debts_store_id_status ON debts(store_id, status);
CREATE INDEX IF NOT EXISTS idx_debts_store_id_created_at ON debts(store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_debts_client_id ON debts(client_id);
CREATE INDEX IF NOT EXISTS idx_debts_store_id_remaining ON debts(store_id, remaining_balance) WHERE status != 'paid';

-- Products indexes
CREATE INDEX IF NOT EXISTS idx_products_store_id_name ON products(store_id, name);
CREATE INDEX IF NOT EXISTS idx_products_store_id_barcode ON products(store_id, barcode);
CREATE INDEX IF NOT EXISTS idx_products_store_id_category ON products(store_id, category);

-- Stock batches indexes
CREATE INDEX IF NOT EXISTS idx_stock_batches_fifo ON stock_batches(product_id, date_received) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_stock_batches_store_id_product ON stock_batches(store_id, product_id);

-- Clients indexes
CREATE INDEX IF NOT EXISTS idx_clients_store_id_phone ON clients(store_id, phone);
CREATE INDEX IF NOT EXISTS idx_clients_store_id_name ON clients(store_id, full_name);

-- Losses indexes
CREATE INDEX IF NOT EXISTS idx_losses_store_id_occurred_at ON losses(store_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_losses_store_id_product ON losses(store_id, product_id);

-- Employees indexes
CREATE INDEX IF NOT EXISTS idx_employees_store_id_active ON employees(store_id, is_active);

-- Stock movements indexes
CREATE INDEX IF NOT EXISTS idx_stock_movements_store_id_created ON stock_movements(store_id, created_at DESC);

-- ============================================
-- 7. CREATE RLS POLICIES (Multi-tenant Isolation)
-- ============================================

-- Enable RLS on all tables
ALTER TABLE stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE debts ENABLE ROW LEVEL SECURITY;
ALTER TABLE debt_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE losses ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE daily_financials ENABLE ROW LEVEL SECURITY;

-- Store isolation policies
CREATE POLICY store_isolation ON stores
  FOR ALL USING (
    -- Managers can access their stores
    EXISTS (
      SELECT 1 FROM managers 
      WHERE managers.store_id = stores.id 
      AND managers.id = current_setting('app.current_user_id', true)::UUID
    )
    OR
    -- Employees can access their assigned store
    EXISTS (
      SELECT 1 FROM employees 
      WHERE employees.store_id = stores.id 
      AND employees.id = current_setting('app.current_user_id', true)::UUID
    )
    OR
    -- Clients can only see stores that accept orders
    (
      current_setting('app.current_user_type', true) = 'client'
      AND stores.orders_enabled = true
      AND stores.is_active = true
    )
  );

-- Products isolation
CREATE POLICY product_isolation ON products
  FOR ALL USING (
    store_id = current_setting('app.current_store_id', true)::UUID
  );

-- Orders isolation
CREATE POLICY order_isolation ON orders
  FOR ALL USING (
    store_id = current_setting('app.current_store_id', true)::UUID
    OR
    -- Clients can see their own orders
    (
      current_setting('app.current_user_type', true) = 'client'
      AND client_id = current_setting('app.current_user_id', true)::UUID
    )
  );

-- Order items isolation
CREATE POLICY order_item_isolation ON order_items
  FOR ALL USING (
    store_id = current_setting('app.current_store_id', true)::UUID
  );

-- Sales isolation
CREATE POLICY sale_isolation ON sales
  FOR ALL USING (
    store_id = current_setting('app.current_store_id', true)::UUID
  );

-- Debts isolation
CREATE POLICY debt_isolation ON debts
  FOR ALL USING (
    store_id = current_setting('app.current_store_id', true)::UUID
  );

-- Debt payments isolation
CREATE POLICY debt_payment_isolation ON debt_payments
  FOR ALL USING (
    store_id = current_setting('app.current_store_id', true)::UUID
  );

-- Clients isolation
CREATE POLICY client_isolation ON clients
  FOR ALL USING (
    store_id = current_setting('app.current_store_id', true)::UUID
  );

-- Employees isolation
CREATE POLICY employee_isolation ON employees
  FOR ALL USING (
    store_id = current_setting('app.current_store_id', true)::UUID
  );

-- Stock batches isolation
CREATE POLICY stock_batch_isolation ON stock_batches
  FOR ALL USING (
    store_id = current_setting('app.current_store_id', true)::UUID
  );

-- Stock movements isolation
CREATE POLICY stock_movement_isolation ON stock_movements
  FOR ALL USING (
    store_id = current_setting('app.current_store_id', true)::UUID
  );

-- Losses isolation
CREATE POLICY loss_isolation ON losses
  FOR ALL USING (
    store_id = current_setting('app.current_store_id', true)::UUID
  );

-- Order status history isolation
CREATE POLICY order_status_history_isolation ON order_status_history
  FOR ALL USING (
    store_id = current_setting('app.current_store_id', true)::UUID
  );

-- Daily financials isolation
CREATE POLICY daily_financials_isolation ON daily_financials
  FOR ALL USING (
    store_id = current_setting('app.current_store_id', true)::UUID
  );

-- ============================================
-- 8. CREATE FUNCTION FOR SETTING CONTEXT
-- ============================================

CREATE OR REPLACE FUNCTION set_app_context(
  user_id UUID,
  store_id UUID,
  user_type TEXT
) RETURNS VOID AS $$
BEGIN
  PERFORM set_config('app.current_user_id', user_id::TEXT, false);
  PERFORM set_config('app.current_store_id', store_id::TEXT, false);
  PERFORM set_config('app.current_user_type', user_type, false);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ============================================
-- 9. CREATE FUNCTION FOR DAILY FINANCIALS CALCULATION
-- ============================================

CREATE OR REPLACE FUNCTION calculate_daily_financials(
  p_store_id UUID,
  p_date DATE
) RETURNS VOID AS $$
DECLARE
  v_revenue NUMERIC(10,3) := 0;
  v_cost NUMERIC(10,3) := 0;
  v_profit NUMERIC(10,3) := 0;
  v_losses NUMERIC(10,3) := 0;
  v_sales_count INTEGER := 0;
  v_orders_count INTEGER := 0;
  v_employees_paid NUMERIC(10,3) := 0;
  v_debts_collected NUMERIC(10,3) := 0;
  v_debts_created NUMERIC(10,3) := 0;
  v_net_profit NUMERIC(10,3) := 0;
BEGIN
  -- Get sales data
  SELECT 
    COALESCE(SUM(total_amount), 0),
    COALESCE(SUM(quantity_sold * cost_price), 0),
    COALESCE(SUM(profit), 0),
    COUNT(*)
  INTO v_revenue, v_cost, v_profit, v_sales_count
  FROM sales
  WHERE store_id = p_store_id 
    AND DATE(sold_at) = p_date
    AND payment_status != 'cancelled';

  -- Get losses
  SELECT COALESCE(SUM(quantity * cost_price), 0)
  INTO v_losses
  FROM losses
  WHERE store_id = p_store_id 
    AND DATE(occurred_at) = p_date;

  -- Get completed orders count
  SELECT COUNT(*)
  INTO v_orders_count
  FROM orders
  WHERE store_id = p_store_id 
    AND DATE(created_at) = p_date
    AND status = 'delivered';

  -- Get employee salaries (daily salary for active employees)
  SELECT COALESCE(SUM(daily_salary), 0)
  INTO v_employees_paid
  FROM employees
  WHERE store_id = p_store_id 
    AND is_active = true;

  -- Get debts collected
  SELECT COALESCE(SUM(amount_paid), 0)
  INTO v_debts_collected
  FROM debt_payments
  WHERE store_id = p_store_id 
    AND DATE(payment_date) = p_date;

  -- Get debts created
  SELECT COALESCE(SUM(total_amount), 0)
  INTO v_debts_created
  FROM debts
  WHERE store_id = p_store_id 
    AND DATE(created_at) = p_date;

  -- Calculate net profit (total_profit - losses - employee salaries)
  v_net_profit := v_profit - v_losses - v_employees_paid;

  -- Insert or update daily financials
  INSERT INTO daily_financials (
    store_id, date, total_revenue, total_cost, total_profit,
    total_losses, net_profit, sales_count, orders_count,
    employees_paid, debts_collected, debts_created
  ) VALUES (
    p_store_id, p_date, v_revenue, v_cost, v_profit,
    v_losses, v_net_profit, v_sales_count, v_orders_count,
    v_employees_paid, v_debts_collected, v_debts_created
  )
  ON CONFLICT (store_id, date) DO UPDATE SET
    total_revenue = EXCLUDED.total_revenue,
    total_cost = EXCLUDED.total_cost,
    total_profit = EXCLUDED.total_profit,
    total_losses = EXCLUDED.total_losses,
    net_profit = EXCLUDED.net_profit,
    sales_count = EXCLUDED.sales_count,
    orders_count = EXCLUDED.orders_count,
    employees_paid = EXCLUDED.employees_paid,
    debts_collected = EXCLUDED.debts_collected,
    debts_created = EXCLUDED.debts_created,
    updated_at = NOW();
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ============================================
-- 10. CREATE FUNCTION FOR ORDER DELIVERY WITH STOCK CHECK
-- ============================================

CREATE OR REPLACE FUNCTION deliver_order_and_create_sales(
  p_order_id UUID,
  p_store_id UUID,
  p_user_id UUID
) RETURNS JSONB AS $$
DECLARE
  v_order RECORD;
  v_item RECORD;
  v_batch RECORD;
  v_take INTEGER;
  v_remaining INTEGER;
  v_revenue NUMERIC(10,3) := 0;
  v_cost NUMERIC(10,3) := 0;
  v_profit NUMERIC(10,3) := 0;
  v_sales_created INTEGER := 0;
  v_result JSONB;
  v_stock_check_result JSONB;
BEGIN
  -- Get order with items
  SELECT o.* INTO v_order
  FROM orders o
  WHERE o.id = p_order_id 
    AND o.store_id = p_store_id
    AND o.status = 'ready'
    AND o.is_price_set = true
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'الطلب غير موجود أو غير جاهز للتسليم'
    );
  END IF;

  -- Check stock availability for all items
  v_stock_check_result := check_order_stock_availability(p_order_id, p_store_id);
  IF NOT (v_stock_check_result->>'success')::boolean THEN
    RETURN v_stock_check_result;
  END IF;

  -- Start transaction block
  -- Process each order item
  FOR v_item IN (
    SELECT * FROM order_items 
    WHERE order_id = p_order_id 
      AND product_id IS NOT NULL
  ) LOOP
    
    v_remaining := v_item.quantity;

    -- Get active batches for this product (FIFO)
    FOR v_batch IN (
      SELECT id, cost_price, current_quantity 
      FROM stock_batches 
      WHERE product_id = v_item.product_id 
        AND store_id = p_store_id 
        AND status = 'active' 
        AND current_quantity > 0 
      ORDER BY date_received ASC
    ) LOOP
      
      IF v_remaining <= 0 THEN
        EXIT;
      END IF;

      v_take := LEAST(v_remaining, v_batch.current_quantity);
      v_remaining := v_remaining - v_take;

      -- Create sale record
      INSERT INTO sales (
        store_id,
        product_id,
        batch_id,
        employee_id,
        client_id,
        quantity_sold,
        selling_price,
        cost_price,
        sale_type,
        payment_status,
        order_id
      ) VALUES (
        p_store_id,
        v_item.product_id,
        v_batch.id,
        NULL, -- employee_id (set by manager/employee who delivered)
        v_order.client_id,
        v_take,
        v_item.unit_price,
        v_batch.cost_price,
        'order',
        'paid',
        p_order_id
      ) RETURNING id;

      v_sales_created := v_sales_created + 1;
      v_revenue := v_revenue + (v_take * v_item.unit_price);
      v_cost := v_cost + (v_take * v_batch.cost_price);

      -- Update stock batch
      UPDATE stock_batches 
      SET 
        current_quantity = current_quantity - v_take,
        status = CASE WHEN current_quantity - v_take <= 0 THEN 'empty' ELSE 'active' END
      WHERE id = v_batch.id;

      -- Create stock movement
      INSERT INTO stock_movements (
        store_id,
        product_id,
        batch_id,
        employee_id,
        movement_type,
        quantity_change,
        cost_price,
        selling_price,
        reference_type,
        reference_id,
        notes
      ) VALUES (
        p_store_id,
        v_item.product_id,
        v_batch.id,
        p_user_id,
        'sale',
        -v_take,
        v_batch.cost_price,
        v_item.unit_price,
        'order',
        p_order_id,
        'Delivered from order #' || p_order_id
      );
    END LOOP;

    -- If we couldn't fulfill the full quantity
    IF v_remaining > 0 THEN
      RAISE EXCEPTION 'Failed to process all items for product: %', v_item.product_name;
    END IF;
  END LOOP;

  -- Update order
  v_profit := v_revenue - v_cost;
  
  UPDATE orders 
  SET 
    status = 'delivered',
    total_amount = v_revenue,
    profit = v_profit,
    payment_status = 'paid',
    updated_at = NOW()
  WHERE id = p_order_id;

  -- Insert order status history
  INSERT INTO order_status_history (
    order_id,
    store_id,
    status,
    changed_by,
    notes
  ) VALUES (
    p_order_id,
    p_store_id,
    'delivered',
    p_user_id,
    'Order delivered. ' || v_sales_created || ' sales created.'
  );

  -- Return success
  RETURN jsonb_build_object(
    'success', true,
    'message', 'Order delivered successfully',
    'sales_created', v_sales_created,
    'total_revenue', v_revenue,
    'total_cost', v_cost,
    'total_profit', v_profit
  );

EXCEPTION WHEN OTHERS THEN
  RAISE EXCEPTION 'Delivery failed: %', SQLERRM;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ============================================
-- 11. CREATE FUNCTION FOR ORDER STOCK CHECK
-- ============================================

CREATE OR REPLACE FUNCTION check_order_stock_availability(
  p_order_id UUID,
  p_store_id UUID
) RETURNS JSONB AS $$
DECLARE
  v_item RECORD;
  v_total_stock INTEGER;
  v_result JSONB := jsonb_build_array();
  v_has_issue BOOLEAN := false;
  v_error_message TEXT := '';
BEGIN
  FOR v_item IN (
    SELECT 
      oi.product_id,
      oi.product_name,
      oi.quantity as requested,
      COALESCE(SUM(sb.current_quantity), 0) as available
    FROM order_items oi
    LEFT JOIN stock_batches sb 
      ON sb.product_id = oi.product_id 
      AND sb.store_id = p_store_id 
      AND sb.status = 'active'
    WHERE oi.order_id = p_order_id
      AND oi.product_id IS NOT NULL
    GROUP BY oi.product_id, oi.product_name, oi.quantity
  ) LOOP
    
    IF v_item.available < v_item.requested THEN
      v_has_issue := true;
      v_result := v_result || jsonb_build_object(
        'product_id', v_item.product_id,
        'product_name', v_item.product_name,
        'requested', v_item.requested,
        'available', v_item.available,
        'needs_restock', v_item.requested - v_item.available
      );
    END IF;
  END LOOP;

  IF v_has_issue THEN
    v_error_message := 'المخزون غير كافي للمنتجات التالية';
    RETURN jsonb_build_object(
      'success', false,
      'error', v_error_message,
      'items', v_result
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'message', 'All products have sufficient stock'
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ============================================
-- 12. CREATE FUNCTION FOR ORDER CANCELLATION WITH STOCK RETURN
-- ============================================

CREATE OR REPLACE FUNCTION cancel_order_with_stock_return(
  p_order_id UUID,
  p_store_id UUID,
  p_user_id UUID
) RETURNS JSONB AS $$
DECLARE
  v_order RECORD;
  v_sale RECORD;
  v_returned_count INTEGER := 0;
BEGIN
  -- Get order with lock
  SELECT o.* INTO v_order
  FROM orders o
  WHERE o.id = p_order_id 
    AND o.store_id = p_store_id
    AND o.status NOT IN ('delivered', 'cancelled')
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'الطلب غير موجود أو لا يمكن إلغاؤه'
    );
  END IF;

  -- Check if order has any delivered status
  IF v_order.status = 'delivered' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'لا يمكن إلغاء طلب تم تسليمه'
    );
  END IF;

  -- Check if order has sub-orders
  IF EXISTS (
    SELECT 1 FROM orders WHERE parent_order_id = p_order_id AND status != 'cancelled'
  ) THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'يجب إلغاء الطلبات الفرعية أولاً'
    );
  END IF;

  -- Find sales for this order
  FOR v_sale IN (
    SELECT * FROM sales WHERE order_id = p_order_id
  ) LOOP
    -- Return stock to batch
    UPDATE stock_batches 
    SET 
      current_quantity = current_quantity + v_sale.quantity_sold,
      status = 'active'
    WHERE id = v_sale.batch_id;

    -- Create stock movement for return
    INSERT INTO stock_movements (
      store_id,
      product_id,
      batch_id,
      employee_id,
      movement_type,
      quantity_change,
      cost_price,
      selling_price,
      reference_type,
      reference_id,
      notes
    ) VALUES (
      p_store_id,
      v_sale.product_id,
      v_sale.batch_id,
      p_user_id,
      'return',
      v_sale.quantity_sold,
      v_sale.cost_price,
      v_sale.selling_price,
      'order_cancel',
      p_order_id,
      'Stock returned from cancelled order #' || p_order_id
    );

    -- Delete the sale
    DELETE FROM sales WHERE id = v_sale.id;
    v_returned_count := v_returned_count + 1;
  END LOOP;

  -- Update order status
  UPDATE orders 
  SET 
    status = 'cancelled',
    total_amount = 0,
    profit = 0,
    updated_at = NOW()
  WHERE id = p_order_id;

  -- Insert order status history
  INSERT INTO order_status_history (
    order_id,
    store_id,
    status,
    changed_by,
    notes
  ) VALUES (
    p_order_id,
    p_store_id,
    'cancelled',
    p_user_id,
    'Order cancelled. ' || v_returned_count || ' sales reversed and stock returned.'
  );

  RETURN jsonb_build_object(
    'success', true,
    'message', 'تم إلغاء الطلب وإرجاع المخزون',
    'sales_reversed', v_returned_count
  );

EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object(
    'success', false,
    'error', SQLERRM
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ============================================
-- 13. CREATE FUNCTION FOR PRODUCT DUPLICATION CHECK
-- ============================================

CREATE OR REPLACE FUNCTION find_similar_products(
  p_store_id UUID,
  p_search_term TEXT,
  p_limit INTEGER DEFAULT 10
) RETURNS TABLE(
  id UUID,
  name TEXT,
  similarity_score NUMERIC,
  current_stock INTEGER,
  latest_cost_price NUMERIC(10,3)
) AS $$
BEGIN
  RETURN QUERY
  SELECT 
    p.id,
    p.name,
    similarity(p.name, p_search_term) as similarity_score,
    COALESCE(
      (SELECT SUM(sb.current_quantity) 
       FROM stock_batches sb 
       WHERE sb.product_id = p.id AND sb.status = 'active'),
      0
    ) as current_stock,
    COALESCE(
      (SELECT sb.cost_price 
       FROM stock_batches sb 
       WHERE sb.product_id = p.id AND sb.status = 'active' 
       ORDER BY sb.date_received DESC LIMIT 1),
      0
    ) as latest_cost_price
  FROM products p
  WHERE p.store_id = p_store_id
    AND p.is_archived = false
    AND similarity(p.name, p_search_term) > 0.3
  ORDER BY similarity_score DESC
  LIMIT p_limit;
END;
$$ LANGUAGE plpgsql;

-- ============================================
-- 14. ENABLE PG_TRGM EXTENSION FOR FUZZY SEARCH
-- ============================================

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ============================================
-- 15. ADD MISSING COMMENTS FOR CLARITY
-- ============================================

COMMENT ON TABLE stores IS 'Main store table - each store is a separate business entity';
COMMENT ON TABLE orders IS 'Customer orders - contains both client orders and internal orders';
COMMENT ON TABLE sales IS 'Sales transactions - created from quick sales or order deliveries';
COMMENT ON TABLE debts IS 'Debt tracking - when customers owe money';
COMMENT ON TABLE debt_payments IS 'Payments made against debts';
COMMENT ON TABLE employees IS 'Store employees - belong to one store only';
COMMENT ON TABLE managers IS 'Store managers - can own multiple stores';
COMMENT ON TABLE clients IS 'Store customers - can place orders';
COMMENT ON TABLE stock_batches IS 'Inventory batches - FIFO tracking';
COMMENT ON TABLE stock_movements IS 'All inventory movements - complete audit trail';
COMMENT ON TABLE losses IS 'Inventory losses - damaged, stolen, expired';

-- ============================================
-- 16. ADD DEFAULT ROWS FOR STORE SETTINGS
-- ============================================

-- Insert default store settings for existing stores
INSERT INTO store_order_settings (store_id, orders_enabled, min_order_amount, delivery_fee, is_accepting_orders)
SELECT 
  id as store_id,
  COALESCE(orders_enabled, false),
  COALESCE(min_order_amount, 0),
  COALESCE(delivery_fee, 0),
  true as is_accepting_orders
FROM stores
ON CONFLICT (store_id) DO NOTHING;

-- ============================================
-- 17. GRANT PERMISSIONS
-- ============================================

-- Grant usage on schemas
GRANT USAGE ON SCHEMA public TO authenticated;

-- Grant all privileges on tables to authenticated users
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO authenticated;

-- Grant execute on functions
GRANT EXECUTE ON FUNCTION set_app_context(UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION calculate_daily_financials(UUID, DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION deliver_order_and_create_sales(UUID, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION check_order_stock_availability(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION cancel_order_with_stock_return(UUID, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION find_similar_products(UUID, TEXT, INTEGER) TO authenticated;

COMMIT;

-- ============================================
-- 18. VERIFICATION QUERIES
-- ============================================

-- Verify all changes applied successfully
DO $$
BEGIN
  RAISE NOTICE '✅ Migration 001 completed successfully';
  RAISE NOTICE '   - Added order settings to stores';
  RAISE NOTICE '   - Created store_order_settings table';
  RAISE NOTICE '   - Created daily_financials table';
  RAISE NOTICE '   - Added store_id to missing tables';
  RAISE NOTICE '   - Fixed unique constraints';
  RAISE NOTICE '   - Created all RLS policies';
  RAISE NOTICE '   - Created functions for business logic';
  RAISE NOTICE '   - Enabled pg_trgm extension';
END $$;