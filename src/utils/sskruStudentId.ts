/**
 * ============================================================================
 * SRC/UTILS/SSKRUSTUDENTID.TS — SSKRU 10-Digit Student ID Decoder
 * โหลดตารางรหัสสาขา/คณะจากไฟล์ config แยก (src/config/sskruPrograms.secret.json)
 * ซึ่งติด .gitignore ไม่ถูก push ขึ้น Git และไม่ฝังข้อมูลไว้ในไฟล์โค้ดนี้
 * ============================================================================
 */

interface SskruProgramConfig {
  degreeLevels?: Record<string, string>;
  programs?: Record<string, { major: string; faculty: string }>;
  faculties?: Record<string, string>;
  majors?: Record<string, string>;
}

// โหลดไฟล์ config ลับเฉพาะเครื่อง (ติด .gitignore) หรือจาก Environment Variable (VITE_SSKRU_PROGRAMS_JSON) บน Vercel/Netlify
const secretModules = import.meta.glob<SskruProgramConfig>(
  '../config/sskruPrograms.secret.json',
  { eager: true, import: 'default' }
);

function loadProgramConfig(): SskruProgramConfig {
  const fromFile = Object.values(secretModules)[0];
  if (fromFile && fromFile.programs && Object.keys(fromFile.programs).length > 0) {
    return fromFile;
  }
  const rawEnv = (import.meta.env.VITE_SSKRU_PROGRAMS_JSON || '').trim();
  if (rawEnv) {
    try {
      return JSON.parse(rawEnv) as SskruProgramConfig;
    } catch {
      // ignore invalid JSON in env
    }
  }
  return {};
}

const programConfig: SskruProgramConfig = loadProgramConfig();

const DEGREE_LEVELS: Record<string, string> = programConfig.degreeLevels || {
  '1': 'ภาคปกติ',
  '2': 'กศ.บป.',
  '3': 'ปริญญาโท และ ปริญญาเอก'
};
const PROGRAMS = programConfig.programs || {};
const FACULTY_PREFIXES = programConfig.faculties || {};
const MAJOR_SUFFIXES = programConfig.majors || {};

export type StudentIdStatus =
  | 'ACTIVE'
  | 'OVER_DURATION'
  | 'INVALID_YEAR'
  | 'INVALID_PROGRAM'
  | 'INVALID_FORMAT';

export interface DecodedSskruStudent {
  isValid: boolean;
  status: StudentIdStatus;
  errorTitle?: string;
  errorDetail?: string;
  studentId: string;
  admissionYearShort: number;
  admissionYearBE: number;
  yearLevel: number;
  maxStudyYears: number;
  yearLabel: string;
  programCode: string;
  programLabel: string;
  majorCode: string;
  majorName: string;
  facultyName: string;
  section: string;
  seatNo: string;
}

export function decodeSskruStudentId(rawInput: string): DecodedSskruStudent | null {
  const digits = String(rawInput || '').replace(/\D/g, '');
  if (digits.length !== 10) return null;

  const yearShortStr = digits.slice(0, 2);
  const yearShort = Number(yearShortStr);
  const programCode = digits.slice(2, 3);
  const majorCode = digits.slice(3, 7);
  const section = digits.slice(7, 8);
  const seatNo = digits.slice(8, 10);

  // คำนวณตามปีการศึกษาไทย (ม.ค.–พ.ค. ยังนับเป็นปีการศึกษา พ.ศ. ก่อนหน้า)
  const now = new Date();
  const currentBE = now.getFullYear() + 543;
  const academicYearBE = now.getMonth() + 1 < 6 ? currentBE - 1 : currentBE;
  const admissionYearBE = 2500 + yearShort;
  const rawYear = academicYearBE - admissionYearBE + 1;

  const hasValidDegree = Boolean(DEGREE_LEVELS[programCode]);
  const programLabel = DEGREE_LEVELS[programCode] || `ไม่ทราบภาค (${programCode})`;

  const exact = PROGRAMS[majorCode];
  const facPrefix = majorCode.slice(0, 2);
  const majSuffix = majorCode.slice(2, 4);

  const matchedFaculty = exact?.faculty || FACULTY_PREFIXES[facPrefix] || '';
  const matchedMajor = exact?.major || (matchedFaculty ? MAJOR_SUFFIXES[majSuffix] || '' : '');
  const hasKnownProgram = Boolean(exact || (matchedFaculty && matchedMajor));

  const majorName = matchedMajor || `ไม่พบรหัสสาขา ${majorCode}`;
  const facultyName = matchedFaculty || 'ไม่พบคณะในระบบ มรภ.ศรีสะเกษ';

  // เกณฑ์ปีการศึกษาปกติ: คณะครุศาสตร์ฯ / บัณฑิตศึกษา สูงสุด 5 ปี, คณะอื่น (รวมพยาบาลศาสตร์) สูงสุด 4 ปี
  const isFiveYearTrack =
    facultyName.includes('ครุศาสตร์') || programCode === '3';
  const maxStudyYears = isFiveYearTrack ? 5 : 4;

  let status: StudentIdStatus = 'ACTIVE';
  let yearLabel = `ปี ${rawYear}`;
  let isValid = true;
  let errorTitle: string | undefined;
  let errorDetail: string | undefined;

  if (rawYear < 1 || rawYear > 30) {
    status = 'INVALID_YEAR';
    yearLabel = `รหัสปีการศึกษาไม่ถูกต้อง (รุ่น ${yearShortStr})`;
    errorTitle = yearLabel;
    errorDetail = 'กรุณาตรวจสอบตัวเลข 2 หลักแรกของรหัสนักศึกษาอีกครั้ง';
    isValid = false;
  } else if (!hasValidDegree) {
    status = 'INVALID_FORMAT';
    yearLabel = `รหัสประเภทนักศึกษาไม่ถูกต้อง (หลักที่ 3 = ${programCode})`;
    errorTitle = 'รหัสภาค/ระดับการศึกษาไม่ถูกต้อง';
    errorDetail = 'หลักที่ 3 ของรหัสนักศึกษา มรภ.ศรีสะเกษ ต้องเป็น 1 (ภาคปกติ), 2 (กศ.บป.) หรือ 3 (บัณฑิตศึกษา)';
    isValid = false;
  } else if (!hasKnownProgram) {
    status = 'INVALID_PROGRAM';
    yearLabel = `ไม่พบรหัสสาขา ${majorCode}`;
    errorTitle = `ไม่พบรหัสสาขา ${majorCode} ในระบบ มรภ.ศรีสะเกษ`;
    errorDetail = 'รหัสนักศึกษานี้อาจกรอกผิดหรือไม่มีอยู่จริง กรุณาตรวจสอบบัตรนักศึกษาอีกครั้ง';
    isValid = false;
  } else if (seatNo === '00' || section === '0') {
    status = 'INVALID_FORMAT';
    yearLabel = 'รหัสหมู่เรียน/เลขที่ไม่ถูกต้อง';
    errorTitle = 'รหัสหมู่เรียนหรือเลขที่ไม่ถูกต้อง';
    errorDetail = 'หมู่เรียน (หลักที่ 8) และเลขที่ (หลักที่ 9–10) ต้องไม่เป็น 0 / 00';
    isValid = false;
  } else if (rawYear > maxStudyYears) {
    status = 'OVER_DURATION';
    yearLabel = `รุ่น ${yearShortStr} (เกินเกณฑ์ ${maxStudyYears} ปี)`;
  }

  return {
    isValid,
    status,
    errorTitle,
    errorDetail,
    studentId: digits,
    admissionYearShort: yearShort,
    admissionYearBE,
    yearLevel: Math.max(1, rawYear),
    maxStudyYears,
    yearLabel,
    programCode,
    programLabel,
    majorCode,
    majorName,
    facultyName,
    section,
    seatNo
  };
}
