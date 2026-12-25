// Turns html/ into png/ with the Pine v4 renderer. Run: node build.mjs && node render.mjs [part of a name…]
import { argv, exit } from 'node:process';
import { render } from '../pine-v4/render.mjs';

const PHONE = [390, 844, 3];
const DESK = [1440, 900, 2];
const FRAME = [1024, 1024, 1];
const VIDEO = [1920, 1080, 1];
const JOBS = {
  'settings-desktop': DESK, 'activity-desktop': DESK, 'coverage-desktop': DESK, 'incident-add-desktop': DESK, 'incident-added-desktop': DESK,
  'settings-phone': PHONE, 'alerts-phone': PHONE, 'activity-phone': PHONE, 'help-phone': PHONE, 'how-it-works': PHONE,
  'state-no-clips-yet': PHONE, 'state-pc-off': PHONE, 'state-drive-disconnected': PHONE, 'state-encrypted-camera': PHONE, 'state-quiet-camera': PHONE, 'state-link-failed': PHONE,
  'plan-paid-through': PHONE, 'plan-ended': PHONE, 'delete-account': PHONE, 'delete-done': PHONE,
  'coverage-phone': PHONE, 'coverage-cameras-phone': PHONE, 'incident-add-phone': PHONE,
  'sheet-everyday': [2206, 990, 1], 'sheet-problems': [2636, 990, 1], 'sheet-plan-and-account': [1776, 990, 1], 'sheet-value': [1346, 990, 1],
  'case-summary-page': [816, 1056, 2], 'case-pdf-preview': [1440, 1140, 2],
  'app-icon': FRAME, 'cover-image': FRAME, 'store-size-check': [1600, 850, 2],
  'video-1-own': VIDEO, 'video-2-saves': VIDEO, 'video-3-files': VIDEO, 'video-4-outlives': VIDEO, 'video-5-case': VIDEO, 'video-6-price': VIDEO, 'video-7-close': VIDEO,
  'video-storyboard': [2400, 1170, 1],
  'drive-only-clips-desktop': DESK, 'drive-only-settings-desktop': DESK, 'drive-only-activity-desktop': DESK,
  'drive-only-sheet-everyday': [2206, 990, 1.5], 'drive-only-sheet-account': [2206, 990, 1.5],
  'drive-only-video-2-saves': VIDEO, 'drive-only-listing-2-saves-itself': FRAME,
};
exit((await render(import.meta.dirname, JOBS, argv.slice(2))) ? 1 : 0);
