-- Canonical category catalogue (DECISIONS Q-21: proposed, awaiting product confirmation).
-- Shipped as a migration so every environment, production included, has the same ids and slugs.
-- Idempotent by slug. Later changes to the catalogue get their own reviewed migration.
INSERT INTO "categories" ("id", "slug", "name", "sort_order") VALUES
  ('6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b01', 'sports', 'Sports', 10),
  ('6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b02', 'outdoors', 'Outdoors & Adventure', 20),
  ('6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b03', 'fitness', 'Fitness & Wellness', 30),
  ('6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b04', 'dance', 'Dance', 40),
  ('6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b05', 'music', 'Music', 50),
  ('6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b06', 'arts-crafts', 'Arts & Crafts', 60),
  ('6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b07', 'food-drink', 'Food & Drink', 70),
  ('6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b08', 'games', 'Games', 80),
  ('6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b09', 'learning', 'Learning & Languages', 90),
  ('6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b0a', 'technology', 'Technology', 100),
  ('6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b0b', 'social', 'Social & Community', 110),
  ('6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b0c', 'volunteering', 'Volunteering', 120)
ON CONFLICT ("slug") DO NOTHING;
