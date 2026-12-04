// Runs before each test file: deterministic config, no reliance on a local .env.
process.env.NODE_ENV = 'test';
process.env.CLIENT_URL = 'http://localhost:5173';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/job_application_tracker_test';
