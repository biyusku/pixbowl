ALTER TABLE `nutrients` ADD `decimals` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
-- Var olan veritabanındaki tohum besinleri; yeni veritabanında tablo boştur, değerleri tohum yazar.
UPDATE `nutrients` SET `decimals` = 0 WHERE `key` IN ('energy', 'protein', 'carbs', 'fat', 'fiber', 'vitamin_c', 'vitamin_a', 'folate', 'calcium', 'magnesium', 'potassium', 'sodium', 'omega3_epa_dha', 'choline', 'water', 'caffeine', 'added_sugar', 'saturated_fat');
--> statement-breakpoint
UPDATE `nutrients` SET `decimals` = 2 WHERE `key` IN ('vitamin_b6');
