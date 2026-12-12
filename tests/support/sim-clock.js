// Loaded before the tests (npm test, npm run check): the tests run on the simulated clock, which
// starts at 8:55 am and moves only with the calls, so times and ids are the same on every run.
// Tests of the real-time clock set CLOCK_MODE themselves. The test files inherit this setting.
if (!process.env.CLOCK_MODE) process.env.CLOCK_MODE = 'simulated';
