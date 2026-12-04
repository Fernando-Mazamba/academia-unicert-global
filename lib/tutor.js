'use strict';
// Contacto do tutor: por defeito, o da Unicert Global. Pode ser alterado em Admin > Configurações.
const { getSetting } = require('./db');
const DEFAULTS = { tutor_name: 'Unicert Global', tutor_whatsapp: '595987560731', tutor_phone: '+595 987 560 731', tutor_email: 'info@unicertglobal.org' };
const tutor = (k) => getSetting(k, DEFAULTS[k]);
module.exports = { tutor, DEFAULTS };
