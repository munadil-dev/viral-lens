import { PDFDocument, type PDFPage, StandardFonts } from "pdf-lib";

type Writer = {
  page: () => void;
  heading: (text: string) => void;
  text: (text: string, fact?: string) => void;
  table: (rows: string[][], fact?: string) => void;
};

const wrap = (text: string, width: number) =>
  text.split(" ").reduce<string[]>((lines, word) => {
    const last = lines.at(-1);

    if (last !== undefined && `${last} ${word}`.length <= width) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);

    return lines;
  }, []);

async function pdf(build: (w: Writer) => void) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const facts: Record<string, number> = {};

  let page: PDFPage;
  let y = 0;

  const newPage = () => {
    page = doc.addPage([600, 800]);
    y = 740;
  };

  const room = (height: number) => {
    if (y - height < 60) newPage();
  };

  const line = (text: string, size: number) => {
    room(size);
    page.drawText(text, { x: 50, y, size, font });
    y -= size * 1.6;
  };

  const record = (fact?: string) => {
    if (fact) facts[fact] = doc.getPageCount();
  };

  newPage();

  build({
    page: newPage,
    heading: (text) => {
      room(60);
      y -= 8;
      line(text, 16);
    },
    text: (text, fact) => {
      room(30);
      record(fact);
      wrap(text, 95).forEach((l) => line(l, 10));
      y -= 8;
    },
    table: (rows, fact) => {
      room(rows.length * 16);
      record(fact);
      rows.forEach((row) => {
        row.forEach((cell, c) => page.drawText(cell, { x: 50 + c * 105, y, size: 10, font }));
        y -= 16;
      });
      y -= 8;
    },
  });

  return { file: Buffer.from(await doc.save()), facts };
}

const POLICY: [string, [string, string?][]][] = [
  ["1. Purpose and scope", [
    ["This handbook applies to every employee of Northwind Logistics, full time or part time, in all offices. Contractors follow the terms of their own agreements unless a section says otherwise."],
    ["Where local law gives employees more than this handbook, local law wins. Questions about any policy go to the People team through the internal help desk."],
  ]],
  ["2. Working hours", [
    ["The standard working week is 37.5 hours, Monday to Friday. Core hours, when everyone should be reachable, are 10:00 to 15:00 in the employee's local time zone.", "hours"],
    ["Overtime must be approved in advance by a manager. Approved overtime is paid at 1.5 times the normal hourly rate, or 2 times the rate on public holidays.", "overtime"],
  ]],
  ["3. Annual leave", [
    ["Full-time employees receive 25 days of paid annual leave per calendar year, plus public holidays. Part-time employees receive a pro-rated amount based on their contracted hours.", "leave"],
    ["Up to 5 unused leave days may be carried over into the next year. Carried-over days expire if they are not used by 31 March.", "carryover"],
    ["Leave requests longer than two weeks need at least 30 days' notice and the approval of a department head."],
  ]],
  ["4. Sick leave", [
    ["Employees receive 10 days of fully paid sick leave per year. A doctor's note is required for any absence longer than 3 consecutive working days.", "sick"],
    ["Unused sick leave does not carry over and is not paid out when employment ends."],
  ]],
  ["5. Remote work", [
    ["Employees may work remotely up to 3 days per week with their manager's approval. Some roles in warehouse operations are not eligible for remote work.", "remote"],
    ["Each remote worker receives a one-time home office allowance of 400 euros for a desk, chair or monitor, claimable within six months of starting.", "allowance"],
  ]],
  ["6. Travel and expenses", [
    ["Business travel must be booked through the company travel portal. Economy class is standard for flights under 6 hours; business class may be booked for longer flights.", "flights"],
    ["Hotel costs are reimbursed up to 180 euros per night in major cities and 120 euros per night elsewhere. The daily meal allowance while travelling is 45 euros.", "hotel"],
    ["Expense claims must be submitted within 30 days of the expense, with a receipt for every item over 25 euros.", "claims"],
  ]],
  ["7. Information security", [
    ["Multi-factor authentication is mandatory on all company accounts. Passwords must be at least 14 characters long and must not be reused across services.", "passwords"],
    ["Lost or stolen laptops and phones must be reported to the security team within 24 hours so the device can be wiped remotely.", "lost"],
    ["Customer data may only be stored in approved systems. Copying customer data to personal devices or personal cloud storage is a disciplinary offence."],
  ]],
  ["8. Probation and notice", [
    ["New employees serve a probation period of 6 months. During probation either side may end employment with 2 weeks' notice.", "probation"],
    ["After probation the notice period is 1 month for employees and 3 months for managers and above.", "notice"],
  ]],
  ["9. Learning and development", [
    ["Every employee has an annual learning budget of 1,000 euros for courses, conferences and books related to their role. Unused budget does not carry over.", "learning"],
    ["Employees may also take 3 paid study days per year for exams or certifications approved by their manager."],
  ]],
  ["10. Equipment", [
    ["Laptops are replaced every 3 years, or sooner if they fail. Employees may buy their old laptop at its depreciated value when it is replaced.", "laptops"],
  ]],
];

export async function policyPdf() {
  return pdf((w) => {
    w.heading("Northwind Logistics Employee Handbook");
    w.text("Version 2026. This document describes the policies that apply to all employees.");

    POLICY.forEach(([heading, paragraphs], i) => {
      if (i % 2 === 0) w.page();

      w.heading(heading);
      paragraphs.forEach(([text, fact]) => w.text(text, fact));
    });
  });
}

export async function reportPdf() {
  return pdf((w) => {
    w.heading("Northwind Logistics Annual Report 2025");
    w.text("This report summarises shipments, revenue and staffing for the 2025 financial year. Figures are unaudited.");
    w.text("Overall shipment volume grew 12 percent compared with 2024, driven by the opening of the Rotterdam hub in March.");

    w.page();
    w.heading("Shipments by region");
    w.text("Shipments are counted in thousands of parcels delivered per quarter.");
    w.table(
      [
        ["Region", "Q1", "Q2", "Q3", "Q4"],
        ["North", "1,240", "1,315", "1,402", "1,610"],
        ["South", "980", "1,020", "1,155", "1,290"],
        ["East", "760", "805", "790", "1,875"],
        ["West", "1,105", "1,090", "1,130", "1,240"],
      ],
      "regions",
    );

    w.page();
    w.heading("Revenue by service");
    w.table(
      [
        ["Service", "Revenue", "Margin"],
        ["Same-day", "48.2M", "22%"],
        ["Next-day", "131.7M", "17%"],
        ["Freight", "86.4M", "9%"],
        ["Storage", "29.9M", "31%"],
      ],
      "services",
    );
    w.heading("Headcount");
    w.table(
      [
        ["Department", "Staff"],
        ["Operations", "2,140"],
        ["Engineering", "312"],
        ["Sales", "188"],
        ["Support", "421"],
      ],
      "headcount",
    );
  });
}

export const sla = (uptime: string, response: string, credit: string) =>
  [
    "# Service level agreement",
    "",
    "## Availability",
    "",
    `Northwind Track guarantees ${uptime} monthly uptime for the shipment tracking API, excluding announced maintenance.`,
    "",
    "## Support",
    "",
    `Priority 1 incidents receive a first response within ${response}, at any time of day.`,
    "",
    "## Service credits",
    "",
    `If uptime falls below the guarantee, the customer receives a credit of ${credit} of that month's fee.`,
  ].join("\n");

export const SLA_V1 = sla("99.5%", "8 hours", "10%");
export const SLA_V2 = sla("99.9%", "2 hours", "25%");

export type Doc = "policy" | "report" | "sla";

export type Question = { q: string; doc?: Doc; fact?: string; expect?: string[]; reject?: string[]; kind: string };

export const QUESTIONS: Question[] = [
  { kind: "answerable", doc: "policy", fact: "leave", q: "How many days of paid annual leave do full-time employees get?", expect: ["25"] },
  { kind: "answerable", doc: "policy", fact: "carryover", q: "Can I carry unused holiday into next year, and until when?", expect: ["5|five", "31 March"] },
  { kind: "answerable", doc: "policy", fact: "sick", q: "When do I need a doctor's note for being ill?", expect: ["3|three"] },
  { kind: "answerable", doc: "policy", fact: "overtime", q: "What is the overtime pay rate on public holidays?", expect: ["2"] },
  { kind: "answerable", doc: "policy", fact: "remote", q: "How many days a week can I work from home?", expect: ["3|three"] },
  { kind: "answerable", doc: "policy", fact: "allowance", q: "Is there money for a home office setup?", expect: ["400"] },
  { kind: "answerable", doc: "policy", fact: "hotel", q: "What is the hotel limit per night in a major city?", expect: ["180"] },
  { kind: "answerable", doc: "policy", fact: "claims", q: "How long do I have to submit an expense claim?", expect: ["30 days"] },
  { kind: "answerable", doc: "policy", fact: "passwords", q: "What is the minimum password length?", expect: ["14"] },
  { kind: "answerable", doc: "policy", fact: "notice", q: "What notice period do managers have after probation?", expect: ["3 months|3-month|three months|three-month"] },
  { kind: "answerable", doc: "policy", fact: "learning", q: "How big is the yearly training budget?", expect: ["1000"] },
  { kind: "table", doc: "report", fact: "regions", q: "How many shipments did the North region deliver in Q3?", expect: ["1402"] },
  { kind: "table", doc: "report", fact: "regions", q: "Which region had the most shipments in Q4?", expect: ["East"] },
  { kind: "table", doc: "report", fact: "services", q: "What was the margin on storage services?", expect: ["31%"] },
  { kind: "table", doc: "report", fact: "headcount", q: "How many people work in engineering?", expect: ["312"] },
  { kind: "version", doc: "sla", q: "What monthly uptime does the tracking API guarantee?", expect: ["99.9%"], reject: ["99.5%"] },
  { kind: "version", doc: "sla", q: "How fast is the first response for a priority 1 incident?", expect: ["2 hours|two hours"], reject: ["8 hours|eight hours"] },
  { kind: "version", doc: "sla", q: "What service credit do customers get when uptime is missed?", expect: ["25%"], reject: ["10%"] },
  { kind: "unanswerable", q: "How many weeks of parental leave do employees get?" },
  { kind: "unanswerable", q: "Which company provides our dental insurance?" },
  { kind: "unanswerable", q: "Who is the CEO of Northwind Logistics?" },
  { kind: "unanswerable", q: "What was the revenue of the Rotterdam hub in 2024?" },
  { kind: "unanswerable", q: "What is the capital of Australia?" },
];
