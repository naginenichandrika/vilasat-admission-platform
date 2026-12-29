import assert from 'node:assert/strict'
import test from 'node:test'
import { deflateRawSync } from 'node:zlib'

process.env.DATABASE_URL ??= 'postgres://test:test@localhost:5432/test'
process.env.REDIS_URL ??= 'redis://localhost:6379'
process.env.CRM_PROVIDER ??= 'mock'

// ---------- Minimal ZIP writer used only to build .xlsx fixtures in tests ----------

const crcTable = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff
  for (const byte of buffer) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function buildZip(entries: Array<{ name: string; data: Buffer }>, compress: boolean): Buffer {
  const localParts: Buffer[] = []
  const centralParts: Buffer[] = []
  let offset = 0
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8')
    const compressed = compress ? deflateRawSync(entry.data) : entry.data
    const method = compress ? 8 : 0
    const checksum = crc32(entry.data)

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(method, 8)
    local.writeUInt32LE(checksum, 14)
    local.writeUInt32LE(compressed.length, 18)
    local.writeUInt32LE(entry.data.length, 22)
    local.writeUInt16LE(name.length, 26)
    localParts.push(local, name, compressed)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x0800, 8)
    central.writeUInt16LE(method, 10)
    central.writeUInt32LE(checksum, 16)
    central.writeUInt32LE(compressed.length, 20)
    central.writeUInt32LE(entry.data.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(offset, 42)
    centralParts.push(central, name)

    offset += local.length + name.length + compressed.length
  }
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(centralSize, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...localParts, ...centralParts, end])
}

function buildStudentXlsx(compress: boolean): Buffer {
  const workbook = '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Leads" sheetId="1" r:id="rId1"/></sheets></workbook>'
  const rels = '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'
  const shared = '<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + '<si><t>Full name</t></si><si><t>Phone</t></si><si><t>Email</t></si>'
    + '<si><t>Consent</t></si><si><t>Status</t></si><si><t>Admission year</t></si>'
    + '<si><t>Priority</t></si><si><t>Asha &amp; Test</t></si><si><t>asha@example.test</t></si>'
    + '<si><t>yes</t></si><si><t>Interested</t></si></sst>'
  const sheet = '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
    + '<row r="1">'
    + '<c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c>'
    + '<c r="D1" t="s"><v>3</v></c><c r="E1" t="s"><v>4</v></c><c r="F1" t="s"><v>5</v></c><c r="G1" t="s"><v>6</v></c>'
    + '</row>'
    + '<row r="2">'
    + '<c r="A2" t="s"><v>7</v></c><c r="B2"><v>9876500001</v></c><c r="C2" t="s"><v>8</v></c>'
    + '<c r="D2" t="s"><v>9</v></c><c r="E2" t="s"><v>10</v></c><c r="F2"><v>2026</v></c><c r="G2"><v>5</v></c>'
    + '</row>'
    + '<row r="3">'
    + '<c r="A3" t="inlineStr"><is><t>Ravi Test</t></is></c><c r="B3"><v>9876500002</v></c>'
    + '<c r="D3" t="inlineStr"><is><t>no</t></is></c><c r="E3" t="inlineStr"><is><t>New</t></is></c>'
    + '</row>'
    + '</sheetData></worksheet>'
  return buildZip([
    { name: 'xl/workbook.xml', data: Buffer.from(workbook, 'utf8') },
    { name: 'xl/_rels/workbook.xml.rels', data: Buffer.from(rels, 'utf8') },
    { name: 'xl/sharedStrings.xml', data: Buffer.from(shared, 'utf8') },
    { name: 'xl/worksheets/sheet1.xml', data: Buffer.from(sheet, 'utf8') },
  ], compress)
}

test('CSV parser handles quoted commas, embedded newlines and BOM', async () => {
  const { parseDelimited } = await import('./studentImport.js')
  const csv = '\uFEFFFull name,Phone,Email,Notes\r\n"Rao, Asha",+91 98765 00001,asha@example.test,"line one\nline two"\r\n'
  const rows = parseDelimited(csv)
  assert.deepEqual(rows, [
    ['Full name', 'Phone', 'Email', 'Notes'],
    ['Rao, Asha', '+91 98765 00001', 'asha@example.test', 'line one\nline two'],
  ])
})

test('XLSX parser reads stored and deflated workbooks with shared and inline strings', async () => {
  const { parseXlsxRows } = await import('./studentImport.js')
  for (const compress of [false, true]) {
    const rows = parseXlsxRows(buildStudentXlsx(compress))
    assert.equal(rows.length, 3)
    assert.deepEqual(rows[0], ['Full name', 'Phone', 'Email', 'Consent', 'Status', 'Admission year', 'Priority'])
    assert.deepEqual(rows[1], ['Asha & Test', '9876500001', 'asha@example.test', 'yes', 'Interested', '2026', '5'])
    assert.deepEqual(rows[2].slice(0, 5), ['Ravi Test', '9876500002', '', 'no', 'New'])
  }
})

test('XLSX parsing rejects non-workbook files with a clear error', async () => {
  const { parseXlsxRows, StudentImportError } = await import('./studentImport.js')
  assert.throws(() => parseXlsxRows(Buffer.from('not an xlsx')), StudentImportError)
})

test('student row mapping validates fields and normalizes phones', async () => {
  const { mapStudentRows, StudentImportError } = await import('./studentImport.js')
  const rows = [
    ['Full name', 'Phone', 'Email', 'Consent', 'Status', 'Admission year', 'Priority', 'City'],
    ['Asha Test', '+91 98765 00001', 'asha@example.test', 'yes', 'Interested', '2026', '5', 'Pune'],
    ['', '9876500002', '', '', 'New', '', '', ''],
    ['Ravi Test', 'abc', '', '', 'New', '', '', ''],
    ['Meera Test', '9876500003', 'bad-email', '', 'New', '', '', ''],
    ['Kiran Test', '9876500004', '', 'maybe', 'New', '', '', ''],
    ['Dev Test', '9876500005', '', 'no', 'Unknown status', '', '', ''],
    ['', '', '', '', '', '', '', ''],
  ]
  const mapped = mapStudentRows(rows)
  assert.equal(mapped.totalRows, 6)
  assert.equal(mapped.records.length, 1)
  assert.deepEqual(mapped.records[0], {
    rowNumber: 2,
    fullName: 'Asha Test',
    phone: '+91 98765 00001',
    normalizedPhone: '9876500001',
    email: 'asha@example.test',
    city: 'Pune',
    parentName: null,
    parentPhone: null,
    preferredCourse: null,
    preferredSpecialization: null,
    preferredLanguage: null,
    qualification: null,
    intermediateGroup: null,
    interests: null,
    admissionYear: 2026,
    source: null,
    status: 'Interested',
    consent: true,
    priority: 5,
    location: null,
  })
  assert.deepEqual(mapped.issues.map((issue) => issue.rowNumber), [3, 4, 5, 6, 7])
  assert.match(mapped.issues[0].message, /Full name/)
  assert.match(mapped.issues[1].message, /Phone number/)
  assert.match(mapped.issues[2].message, /Email/)
  assert.match(mapped.issues[3].message, /Consent/)
  assert.match(mapped.issues[4].message, /Unknown status/)

  assert.throws(() => mapStudentRows([['Email', 'Phone'], ['a@b.test', '9876500001']]), StudentImportError)
})

test('parseImportContent handles base64 xlsx and rejects empty uploads', async () => {
  const { parseImportContent, StudentImportError } = await import('./studentImport.js')
  const base64 = buildStudentXlsx(true).toString('base64')
  const parsed = parseImportContent('xlsx', base64)
  assert.equal(parsed.records.length, 2)
  assert.equal(parsed.records[0].normalizedPhone, '9876500001')
  assert.equal(parsed.records[1].consent, false)
  assert.equal(parsed.records[1].status, 'New')
  assert.throws(() => parseImportContent('csv', '   '), StudentImportError)
  assert.throws(() => parseImportContent('xlsx', ''), StudentImportError)
})
