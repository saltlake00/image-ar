-- 계정 전용 카드(private/ 폴더)를 볼 수 있는 계정 표시. 1이면 볼 수 있다.
-- 켜는 법: npx wrangler d1 execute image-ar --remote --command "UPDATE users SET pack = 1 WHERE email = '...'"
ALTER TABLE users ADD COLUMN pack INTEGER NOT NULL DEFAULT 0;
