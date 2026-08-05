import { Router } from 'express';
import { body } from 'express-validator';
import { authenticate, isOperator, isAnalytics } from '../middleware/auth.middleware';
import { validateRequest } from '../middleware/validate.middleware';
import {
  previewEmergency,
  createEmergency,
  cancelEmergency,
  updateDestination,
  getActiveEmergencies,
  getEmergencyById,
} from '../controllers/emergency.controller';

const emergencyRouter = Router();

/**
 * POST /api/emergency/preview
 */
emergencyRouter.post(
  '/preview',
  authenticate,
  isOperator,
  body('vehicleType')
    .notEmpty().withMessage('vehicleType is required')
    .isIn(['ambulance', 'fire_truck', 'police', 'command'])
    .withMessage('vehicleType must be ambulance, fire_truck, police, or command'),
  body('startLocation')
    .notEmpty().withMessage('startLocation is required')
    .isObject().withMessage('startLocation must be an object'),
  body('destination')
    .notEmpty().withMessage('destination is required')
    .isObject().withMessage('destination must be an object'),
  body('startLocation.lat')
    .optional()
    .isFloat({ min: -90, max: 90 }).withMessage('startLocation.lat must be between -90 and 90'),
  body('startLocation.lng')
    .optional()
    .isFloat({ min: -180, max: 180 }).withMessage('startLocation.lng must be between -180 and 180'),
  body('destination.lat')
    .optional()
    .isFloat({ min: -90, max: 90 }).withMessage('destination.lat must be between -90 and 90'),
  body('destination.lng')
    .optional()
    .isFloat({ min: -180, max: 180 }).withMessage('destination.lng must be between -180 and 180'),
  validateRequest,
  previewEmergency
);

/**
 * POST /api/emergency/create
 *
 * Required fields:
 *   vehicleType            — ambulance | fire_truck | police | command
 *   startLocation          — { lat, lng } OR { address }
 *   destination            — { lat, lng } OR { address }
 *
 * Optional:
 *   callSign, notes, isSimulated
 */
emergencyRouter.post(
  '/create',
  authenticate,
  isOperator,    // ADMIN + OPERATOR only
  body('vehicleType')
    .notEmpty().withMessage('vehicleType is required')
    .isIn(['ambulance', 'fire_truck', 'police', 'command'])
    .withMessage('vehicleType must be ambulance, fire_truck, police, or command'),
  body('startLocation')
    .notEmpty().withMessage('startLocation is required')
    .isObject().withMessage('startLocation must be an object'),
  body('destination')
    .notEmpty().withMessage('destination is required')
    .isObject().withMessage('destination must be an object'),
  body('startLocation.lat')
    .optional()
    .isFloat({ min: -90, max: 90 }).withMessage('startLocation.lat must be between -90 and 90'),
  body('startLocation.lng')
    .optional()
    .isFloat({ min: -180, max: 180 }).withMessage('startLocation.lng must be between -180 and 180'),
  body('destination.lat')
    .optional()
    .isFloat({ min: -90, max: 90 }).withMessage('destination.lat must be between -90 and 90'),
  body('destination.lng')
    .optional()
    .isFloat({ min: -180, max: 180 }).withMessage('destination.lng must be between -180 and 180'),
  body('callSign')
    .optional()
    .isString()
    .isLength({ max: 20 }).withMessage('callSign must be 20 characters or fewer'),
  body('notes')
    .optional()
    .isString()
    .isLength({ max: 500 }).withMessage('notes must be 500 characters or fewer'),
  body('isSimulated')
    .optional()
    .isBoolean().withMessage('isSimulated must be boolean'),
  validateRequest,
  createEmergency
);

/**
 * POST /api/emergency/cancel
 */
emergencyRouter.post(
  '/cancel',
  authenticate,
  isOperator,
  body('vehicleId').notEmpty().withMessage('vehicleId is required'),
  body('reason')
    .optional()
    .isString()
    .isLength({ min: 3, max: 200 }).withMessage('reason must be 3–200 characters'),
  validateRequest,
  cancelEmergency
);

/**
 * POST /api/emergency/update-destination
 */
emergencyRouter.post(
  '/update-destination',
  authenticate,
  isOperator,
  body('vehicleId').notEmpty().withMessage('vehicleId is required'),
  body('newDestination')
    .notEmpty().withMessage('newDestination is required')
    .isObject().withMessage('newDestination must be an object'),
  body('newDestination.lat')
    .optional()
    .isFloat({ min: -90, max: 90 }).withMessage('newDestination.lat out of range'),
  body('newDestination.lng')
    .optional()
    .isFloat({ min: -180, max: 180 }).withMessage('newDestination.lng out of range'),
  validateRequest,
  updateDestination
);

/**
 * GET /api/emergency/active
 */
emergencyRouter.get('/active', authenticate, isAnalytics, getActiveEmergencies);

/**
 * GET /api/emergency/:vehicleId
 */
emergencyRouter.get('/:vehicleId', authenticate, isAnalytics, getEmergencyById);

export default emergencyRouter;
