import { classifyByRules, createRuleClassifier, detectStatus, nameRun, parseSender } from '../src/services/ruleClassifier.js';

const classify = (from, subject, body) => classifyByRules({ from, subject, body });
const brief = (r) => (r.is_job_application ? [r.status, r.company, r.role] : null);

describe('classifyByRules', () => {
  it.each([
    [
      'confirmation with company in the subject and role in the body',
      ['Stripe Recruiting <no-reply@stripe.com>', 'Thank you for applying to Stripe', 'Thanks for applying for the Backend Engineer role at Stripe.'],
      ['Applied', 'Stripe', 'Backend Engineer'],
    ],
    [
      'rejection naming no company (taken from the sender)',
      ['Stripe <no-reply@stripe.com>', 'An update on your application', "Unfortunately we've decided to move forward with other candidates."],
      ['Rejected', 'Stripe', null],
    ],
    [
      'Workday email: company from the text, never "Workday"',
      ['Workday <globex@myworkday.com>', 'Application received', 'Thank you for your interest in Globex Corporation. We have received your application for Data Analyst.'],
      ['Applied', 'Globex Corporation', 'Data Analyst'],
    ],
    [
      'Workday email without a company in the text: company from the sender address',
      ['Workday <initech@myworkday.com>', 'Application received', 'We have received your application.'],
      ['Applied', 'Initech', null],
    ],
    [
      'LinkedIn Easy Apply confirmation',
      ['LinkedIn <jobs-noreply@linkedin.com>', 'Jane, your application was sent to Grab', 'Your application was sent to Grab'],
      ['Applied', 'Grab', null],
    ],
    [
      'Greenhouse: legal suffix stripped, a conditional interview mention stays Applied',
      [
        'Acme Hiring Team <no-reply@us.greenhouse-mail.io>',
        'Thank you for your application',
        'Thank you for applying to the Product Designer position at Acme Inc. If your profile matches, we will be in touch to schedule an interview.',
      ],
      ['Applied', 'Acme', 'Product Designer'],
    ],
    [
      'interview invitation from a person at the company',
      ['Maria Lopez <maria@shopee.com>', 'Interview invitation', 'We would like to invite you to an interview for the Software Engineer role.'],
      ['Interview', 'Shopee', 'Software Engineer'],
    ],
    [
      'assessment',
      ['Talent <talent@initech.com>', 'Next steps', 'Please complete the online assessment on HackerRank for the QA Analyst position.'],
      ['Assessment', 'Initech', 'QA Analyst'],
    ],
    [
      'offer',
      ['Hooli Careers <careers@hooli.com>', 'Offer letter', 'We are delighted to extend an offer for the position of Staff Engineer.'],
      ['Offer', 'Hooli', 'Staff Engineer'],
    ],
    [
      'screening call',
      ['Jo <jo@bigco.io>', 'Your application', 'I would love to set up a quick call to chat about your application for Data Engineer.'],
      ['Screening', 'Bigco', 'Data Engineer'],
    ],
    [
      'withdrawal confirmation',
      ['Initech Careers <careers@initech.com>', 'Application withdrawn', 'Your application has been withdrawn.'],
      ['Withdrawn', 'Initech', null],
    ],
  ])('%s', (_label, [from, subject, body], expected) => {
    expect(brief(classify(from, subject, body))).toEqual(expected);
  });

  it.each([
    ['job alerts', ['LinkedIn Job Alerts <jobalerts-noreply@linkedin.com>', '30+ new jobs for "backend engineer"', 'Apply now: your application could be next.']],
    ['"is hiring" promos', ['LinkedIn <jobs-noreply@linkedin.com>', 'Initech is hiring', 'Your application could be next.']],
    ['non-job "unfortunately"', ['DHL <noreply@dhl.com>', 'Delivery delayed', 'Unfortunately your parcel is delayed.']],
    ['job words but no status', ['Initech <news@initech.com>', 'Life at Initech', 'Meet the team behind our hiring process.']],
    ['unknown company', ['Greenhouse <no-reply@greenhouse.io>', 'Thank you for applying', 'We received your application.']],
  ])('ignores %s', (_label, [from, subject, body]) => {
    const result = classify(from, subject, body);
    expect(result.is_job_application).toBe(false);
    expect(result).toMatchObject({ company: null, role: null, status: null });
  });

  it('writes a one-line summary', () => {
    expect(classify('Hooli Careers <careers@hooli.com>', 'Offer letter', 'Your offer letter for the role of Staff Engineer.').summary).toBe(
      'Hooli made an offer for Staff Engineer.',
    );
  });
});

describe('helpers', () => {
  it('detectStatus prefers the strongest unconditional stage', () => {
    expect(detectStatus('Thank you for applying. Unfortunately we will not move forward.')).toBe('Rejected');
    expect(detectStatus('Thanks for applying. If shortlisted, we will schedule an interview.')).toBe('Applied');
  });

  it('nameRun reads capitalised words and stops at lower-case words or sentence ends', () => {
    expect(nameRun('Bank of America and more').name).toBe('Bank of America');
    expect(nameRun('Globex Corporation. We will').name).toBe('Globex Corporation');
    expect(nameRun('our team').name).toBe('');
  });

  it('parseSender splits display name and address', () => {
    expect(parseSender('"Acme Hiring" <No-Reply@Acme.com>')).toEqual({ display: 'Acme Hiring', local: 'no-reply', domain: 'acme.com' });
    expect(parseSender('jobs@acme.co.uk')).toEqual({ display: '', local: 'jobs', domain: 'acme.co.uk' });
  });

  it('createRuleClassifier exposes the classifier interface', async () => {
    const classifier = createRuleClassifier();
    expect(classifier.model).toBe('rules');
    await expect(classifier.classify({ from: 'x@y.com', subject: 'Hello', body: '' })).resolves.toMatchObject({ is_job_application: false });
  });
});
