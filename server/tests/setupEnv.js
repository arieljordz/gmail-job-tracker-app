// Runs before each test file: deterministic config, no reliance on a local .env.
process.env.NODE_ENV = 'test';
process.env.CLIENT_URL = 'http://localhost:5173';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/job_application_tracker_test';

process.env.JWT_SECRET = 'test-jwt-secret-that-is-long-enough-for-hs256-signing';
process.env.TOKEN_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.GOOGLE_CLIENT_ID = 'test-client-id.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';
process.env.GOOGLE_REDIRECT_URI = 'http://localhost:5000/api/auth/google/callback';
process.env.COOKIE_SECURE = 'true';
process.env.CLASSIFIER = 'rules';
