export interface FAQEntry {
  q: string;
  a: string;
}

export interface FAQCategory {
  id: string;
  title: string;
  items: FAQEntry[];
}

// Answers are plain text. Lines starting with "•" or "1." render as list items.
export const faqCategories: FAQCategory[] = [
  {
    id: 'about',
    title: 'About NS Pinnacle Recruitment',
    items: [
      {
        q: 'What does NS Pinnacle Recruitment do?',
        a: 'We are a South African recruitment agency specialising in placing local candidates in agricultural positions on farms in the United States of America through the H-2A visa programme. We guide you through the entire process — from your first application right through to your departure.',
      },
      {
        q: 'What kind of farm work do you recruit for?',
        a: `Positions fall into three main focus areas:
• Crops – seasonal and permanent crop farming positions across a wide range of US farm types
• Farming Equipment – operating tractors, combines, harvesters and other modern agricultural machinery
• Livestock – animal husbandry and livestock management roles on American farms`,
      },
      {
        q: "What is NS Pinnacle Recruitment's fee?",
        a: 'THERE ARE NO FEES – WE DO NOT CHARGE APPLICANTS ANY FEES TO ASSIST WITH YOUR SECURING A JOB IN THE US.',
      },
      {
        q: 'Will I have someone to help me through the process?',
        a: 'Yes. Every applicant is assigned their own personal designated agent, who will give you regular updates throughout the entire process — from your initial application right through to your pre-departure information pack.',
      },
      {
        q: 'How can I get in touch with NS Pinnacle Recruitment?',
        a: `• Email: gauteng@nspinnaclerecruit.com
• WhatsApp: 061 531 2915
• Once you have registered, your personal agent will also contact you directly.`,
      },
    ],
  },
  {
    id: 'how-it-works',
    title: 'How It Works',
    items: [
      {
        q: 'How does the process work from start to finish?',
        a: `The process follows these steps:
1. Complete our online application form
2. You are assigned a personal agent
3. We conduct interviews and select suitable candidates
4. You receive an employment offer from a US farm
5. Paperwork is submitted for work permit approval (approximately 3–4 months)
6. Apply for your H-2A visa (approximately 1–4 weeks)
7. Book your flights and arrange travel insurance
8. Receive your pre-departure information pack
9. Travel to the USA and start work`,
      },
      {
        q: 'How long does the whole process take?',
        a: 'Work permit approval takes approximately 3–4 months after your paperwork is submitted, and the H-2A visa application takes approximately 1–4 weeks after that. Your personal agent will keep you updated at every stage.',
      },
      {
        q: 'What is a H-2A visa?',
        a: `The H-2A is a temporary agricultural visa (non-immigrant visa) that allows foreigners to enter the USA and perform agricultural labour on a seasonal basis.

To apply you will need:
• An approved work permit
• A valid passport with at least 6 months validity remaining
• Passport-sized photos (5cm × 5cm)`,
      },
      {
        q: 'What is it going to cost me initially?',
        a: `There are three initial costs to consider:

1. Airline Ticket – approximately R18,000 – R26,000. Half is reimbursed upon your arrival in the USA, and the balance is reimbursed after you complete your contract.
2. Visa Fee – approximately $190 (±R3,500). This is fully reimbursed by your US employer.
3. Travel & Medical Insurance – cost varies depending on your age and the length of your stay. This cost is NOT reimbursed.`,
      },
    ],
  },
  {
    id: 'filling-out',
    title: 'Filling Out Your Application',
    items: [
      {
        q: 'What do I need before I start my application?',
        a: `Have the following ready:
• A valid passport and driver's licence (Code 8 or Code 10)
• Proven farming experience
• Details of your current and previous employers, including a contact person for each
• 3 references from previous employers including their contact numbers
• Your next of kin's contact details
• Your documents (see "Which documents do I need to upload?")`,
      },
      {
        q: 'How do I apply?',
        a: `1. Go to the Candidate Registration page
2. Fill in each section: personal information, lifestyle & health, family, next of kin, passport & visa, education & employment, equipment experience and skills
3. Upload your documents
4. Create a password (at least 6 characters) for your candidate profile
5. Click submit — you will receive a confirmation email`,
      },
      {
        q: 'Which fields are compulsory?',
        a: `You cannot submit the form without:
• Your first name and last name
• Your contact number
• Your email address and a password (at least 6 characters)

For your application to be COMPLETE and considered for placement, you also need your ID number, date of birth, physical address, the smoking, alcohol and English questions, marital status, next of kin details, passport number, issue and expiry dates, and the documents listed below.`,
      },
      {
        q: "What if I don't have all my information or documents ready yet?",
        a: 'You can still submit your application. The form will show you exactly what is missing, and your profile will be marked as INCOMPLETE. An incomplete profile will not be considered for placement until the missing information is added — so sign in and complete it as soon as you can.',
      },
      {
        q: "What do I do with questions that don't apply to me?",
        a: `Leave them blank. For example:
• If you are not married, leave the spouse details and date of marriage empty
• If you have never applied for a US visa, leave the previous visa application empty and select N/A for the visa outcome
• If you don't have a Social Security Number, leave it empty`,
      },
      {
        q: 'Which documents do I need to upload?',
        a: `Required for a complete application:
• A head & shoulder photo
• A copy of your passport
• Your ID document
• A SAPS criminal record check

Also upload, if you have them:
• Your driver's licence
• Copies of any previous H-2A visas
• Any additional certificates or qualifications (e.g. a welding certificate) — give each one a title`,
      },
      {
        q: 'What file types can I upload?',
        a: 'Please upload documents as PDF, JPEG or PNG files. Avoid HEIC files (the default photo format on many iPhones) — they cannot always be processed. If you are using an iPhone, take a screenshot of the photo or change your camera setting to "Most Compatible" before uploading. Make sure every document is clear and fully readable.',
      },
      {
        q: 'How much detail should I give about my experience?',
        a: 'As much as possible. In the employment section, describe your duties at your current and previous jobs. In the equipment section, list the tractors, combines, sprayers, trucks and other machinery you have operated (brand, size and how long). In the skills section, describe your mechanical, livestock, crop and irrigation experience. This is what US farms use to decide whether you are a good fit.',
      },
      {
        q: 'Do I have to answer the health and criminal record questions honestly?',
        a: 'Yes. Please declare any health issues or criminal record truthfully — you will also be uploading a SAPS criminal record check with your application. Your personal agent will discuss anything you declare with you.',
      },
    ],
  },
  {
    id: 'after-applying',
    title: 'After You Apply',
    items: [
      {
        q: 'What happens after I submit my application?',
        a: 'You will receive a welcome email confirming that your profile has been created. Your personal agent will then review your profile and be in contact with you regarding interviews and your application status.',
      },
      {
        q: 'Can I update my application after submitting it?',
        a: 'Yes. Sign in to your candidate profile at any time using Candidate Login to view or update your information and upload additional documents. You will receive an email confirming your profile update.',
      },
      {
        q: 'I forgot my password. What do I do?',
        a: 'On the Candidate Login page, click "Forgot your password?" and enter the email address you registered with. We will email you a link to reset your password.',
      },
      {
        q: 'It says my email is already registered. What now?',
        a: 'This means you already have a profile with us. Please sign in on the Candidate Login page instead of registering again. If you do not remember your password, use "Forgot your password?" to reset it.',
      },
    ],
  },
];
