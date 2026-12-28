// Runs once, before the tests.
import { chromium } from '@playwright/test';
import { checkChrome } from './setup.mjs';

export default () => checkChrome((options) => chromium.launch(options));
