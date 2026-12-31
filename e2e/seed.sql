INSERT OR IGNORE INTO users (id, email, name) VALUES (1, 'e2e@example.com', 'E2E');
INSERT INTO projects (id, user_id, name, is_inbox, position) VALUES (1, 1, 'Inbox', 1, 0);
INSERT INTO projects (id, user_id, name, is_favorite, position, favorite_position) VALUES (2, 1, 'Agency', 1, 1, 0);
INSERT INTO tasks (user_id, project_id, title, due_date, priority) VALUES (1, 2, 'Send the proposal', date('now'), 1);
INSERT INTO tasks (user_id, project_id, title, due_date, priority) VALUES (1, 1, 'Check the back-up', date('now'), 3);
INSERT INTO tasks (user_id, project_id, title, due_date, priority, done_at) VALUES (1, 2, 'Restart the staging server', date('now'), 2, datetime('now'));
INSERT INTO tasks (user_id, project_id, title, due_date) VALUES (1, 2, 'Plan the updates', date('now', '+3 day'));
