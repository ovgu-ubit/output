import type { Institute } from './Institute.entity';

export type InstituteSeed = Pick<Institute, 'label' | 'short_label'> & {
    aliases?: string[];
    children?: InstituteSeed[];
};

// Source: 2026_OVGU Orga.xlsx, Tabelle1.
export const OVGU_INSTITUTE_SEED: InstituteSeed = {
    label: 'Otto-von-Guericke-Universität Magdeburg',
    short_label: 'OVGU',
    aliases: [
        'otto von guericke u. magdeburg', 'otto-von-guericke universität', 'otto-von-guericke-universität',
        'otto von guericke university', 'otto-von-guericke university', 'otto-von-guericke-university',
        'university of magdeburg', 'otto von guericke universität',
    ],
    children: [
        {
            label: 'OVGU ohne FME',
            short_label: 'OVGU ohne FME',
            children: [
                {
                    label: 'Zentrale Einrichtungen',
                    short_label: 'ZE',
                    children: [
                        { label: 'Universitätsbibliothek', short_label: 'UB', aliases: ['university library'] },
                        {
                            label: 'Universitätsrechenzentrum',
                            short_label: 'URZ',
                            aliases: [
                                'university computer center',
                            ],
                        },
                        { label: 'Graduate Academy', short_label: 'GA' },
                        { label: 'Institut für Kompetenz in AutoMobilität', short_label: 'IKAM' },
                        { label: 'Medien, Kommunikation, Marketing', short_label: 'MKM' },
                        { label: 'Sportzentrum', short_label: 'SPOZ' },
                        { label: 'Sprachenzentrum', short_label: 'SPRZ' },
                        { label: 'Transfer- und Gründerzentrum', short_label: 'TUGZ' },
                        { label: 'Zentrum für Lehrerbildung', short_label: 'ZLB' },
                        { label: 'Zentrum für wissenschaftliche Weiterbildung', short_label: 'ZWW' },
                    ],
                },
                {
                    label: 'Fakultät für Wirtschaftswissenschaft',
                    short_label: 'FWW',
                    aliases: ['faculty of economics and management'],
                    children: [
                        { label: 'Juniorprofessur für Data-Driven Decision Support' },
                        { label: 'Juniorprofessur für Experimentelle Wirtschaftsforschung' },
                        { label: 'Juniorprofessur für Financial Economics (IWH)' },
                        { label: 'Professur für Banking and Financial Systems (IWH)' },
                        { label: 'Professur für Bürgerliches Recht, Handels- und Wirtschaftsrecht, Law and Economics' },
                        {
                            label: 'Professur für BWL, insb. Behavioral International Management',
                            aliases: ['behavioral international management'],
                        },
                        { label: 'Professur für BWL, insb. Betriebswirtschaftliche Steuerlehre' },
                        { label: 'Professur für BWL, insb. E-Business' },
                        { label: 'Professur für BWL, insb. Economics of Business and Law' },
                        {
                            label: 'Professur für BWL, insb. Empirische Wirtschaftsforschung',
                            aliases: ['chair in empirical economics', 'empirische wirtschaftsforschung'],
                        },
                        {
                            label: 'Professur für BWL, insb. Entrepreneurship',
                            aliases: ['chair of entrepreneurship'],
                        },
                        {
                            label: 'Professur für BWL, insb. Finanzierung und Banken',
                            aliases: ['department of banking & finance', 'finanzierung und banken'],
                        },
                        {
                            label: 'Professur für BWL, insb. Innovations- und Finanzmanagement',
                            aliases: ['innovations- und finanzmanagement'],
                        },
                        { label: 'Professur für BWL, insb. Internationales Management' },
                        {
                            label: 'Professur für BWL, insb. Management Science',
                            aliases: ['chair of management science'],
                        },
                        {
                            label: 'Professur für BWL, insb. Marketing',
                            aliases: ['lehrstuhl für marketing'],
                        },
                        {
                            label: 'Professur für BWL, insb. Operations Management',
                            aliases: ['chair of operations management'],
                        },
                        { label: 'Professur für BWL, insb. Production and Logistics (Apl.)' },
                        {
                            label: 'Professur für BWL, insb. Unternehmensführung und Organisation',
                            aliases: ['unternehmensführung und organisation', 'unternehmensf. u. org.'],
                        },
                        { label: 'Professur für BWL, insb. Unternehmensrechnung und Controlling' },
                        { label: 'Professur für BWL, insb. Unternehmensrechnung/Accounting' },
                        { label: 'Professur für Financial Economics (IWH)' },
                        { label: 'Professur für Organizational Behavior and Human Resource Management (IWH)' },
                        { label: 'Professur für Volkswirtschaftslehre (IWH)' },
                        { label: 'Professur für VWL, insb. Mikroökonomik' },
                        { label: 'Professur für VWL, insb. Angewandte Wirtschaftsforschung' },
                        { label: 'Professur für VWL, insb. Finanzmanagement' },
                        {
                            label: 'Professur für VWL, insb. Makroökonomik',
                            aliases: ['lehrstuhl für makroökonomik'],
                        },
                        { label: 'Professur für VWL, insb. Verhaltensbasierte Sozialpolitik' },
                        { label: 'Professur für VWL, insb. Wirtschaftspolitik' },
                        { label: 'Professur für Wirtschaftswissenschaft: Produktivität und Innovationen (IWH)' },
                    ],
                },
                {
                    label: 'Fakultät für Informatik',
                    short_label: 'FIN',
                    aliases: ['faculty of computer science', 'department of computer science'],
                    children: [
                        {
                            label: 'Institut für Technische und Betriebliche Informationssysteme',
                            short_label: 'FIN-ITI',
                            aliases: [
                                'business information system', 'databases and software engineering',
                                'very large business applications', 'data and knowledge engineering', 'mrcc vlba',
                            ],
                        },
                        {
                            label: 'Institut für Simulation und Graphik',
                            short_label: 'FIN-ISG',
                            aliases: ['simulation and graphics', 'visual computing', 'visualisierung'],
                        },
                        {
                            label: 'Institut für Intelligente Kooperierende Systeme',
                            short_label: 'FIN-IKS',
                            aliases: [
                                'artificial intelligence lab', 'autonomous multisensor systems',
                                'communication and networked systems', 'computational intelligence',
                                'theoretische informatik', 'networks and distributed systems',
                                'software engineering', 'parallel computing', 'ailab',
                                'institute for intelligent cooperating systems',
                                'department of intelligent cooperative systems',
                            ],
                        },
                        { label: 'SAP University Competence Center', short_label: 'FIN-UCC' },
                    ],
                },
                {
                    label: 'Fakultät für Mathematik',
                    short_label: 'FMA',
                    aliases: ['faculty of mathematics', 'department of mathematics'],
                    children: [
                        {
                            label: 'Institut für Algebra und Geometrie',
                            short_label: 'FMA-IAG',
                            aliases: ['institute of algebra and geometry'],
                        },
                        {
                            label: 'Institut für Analysis und Numerik',
                            short_label: 'FMA-IAN',
                            aliases: ['analysis und numerik', 'analysis and numerics'],
                        },
                        {
                            label: 'Institut für Mathematische Optimierung',
                            short_label: 'FMA-IMO',
                            aliases: ['mathopt', 'mathematical algorithmic optimization', 'mathematical optimization'],
                        },
                        {
                            label: 'Institut für Mathematische Stochastik',
                            short_label: 'FMA-IMST',
                            aliases: ['mathematical stochastics'],
                        },
                    ],
                },
                {
                    label: 'Fakultät für Maschinenbau',
                    short_label: 'FMB',
                    aliases: ['faculty of mechanical engineering', 'faculty for mechanical engineering'],
                    children: [
                        {
                            label: 'Institut für Engineering von Produkten und Systemen',
                            short_label: 'FMB-IEPS',
                            aliases: [
                                'institute for engineering of products and systems', 'chair of mechatronics',
                                'chair of production systems and automation',
                                'institute of engineering of products and systems',
                                'institute of logistics and material handling systems',
                                'produktentwicklung und konstruktion', 'lehrstuhl für mechatronik',
                            ],
                        },
                        {
                            label: 'Institut für Werkstoffe, Technologien und Mechanik',
                            short_label: 'FMB-IWTM',
                            aliases: [
                                'materials, technologies and mechanics', 'manufacturing technology with focus machining',
                                'werkstoffe, technologien und mechanik', 'material, technologies and mechanics',
                                'high temperature materials', 'joining technology',
                                'core facility for microscopy and materials analysis', 'department of engineering mechanics',
                            ],
                        },
                        { label: 'Digitales Anwendungszentrum Galileo-Transport', short_label: 'FMB-DA' },
                    ],
                },
                {
                    label: 'Fakultät für Verfahrens- und Systemtechnik',
                    short_label: 'FVST',
                    aliases: [
                        'faculty for process and systems engineering', 'department process systems engineering',
                        'faculty of process and systems engineering',
                    ],
                    children: [
                        {
                            label: 'Institut für Verfahrenstechnik',
                            short_label: 'FVST-IVT',
                            aliases: [
                                'process system engineering', 'bioprocess engineering', 'thermal process engineering',
                                'process systems engineering', 'chemical process engineering', 'mechanical process engineering',
                                'institute of process engineering', 'lehrstuhl für mechanische verfahrenstechnik',
                            ],
                        },
                        {
                            label: 'Institut für Apparate- und Umwelttechnik',
                            short_label: 'FVST-IAUT',
                            aliases: ['apparatus and environmental technology'],
                        },
                        {
                            label: 'Institut für Strömungstechnik und Thermodynamik',
                            short_label: 'FVST-ISUT',
                            aliases: [
                                'fluid dynamics', 'chair of thermodynamics and combustion',
                                'institute of fluid dynamic and thermodynamic',
                                'institute of fluid mechanics and thermodynamics', 'strömungsmechanik und strömungstechnik',
                            ],
                        },
                        {
                            label: 'Institut für Chemie',
                            short_label: 'FVST-ICH',
                            aliases: [
                                'institute for chemistry', 'institute of chemistry', 'industrial chemistry',
                                'core facility tissue engineering', 'chemical institute',
                            ],
                        },
                    ],
                },
                {
                    label: 'Fakultät für Elektrotechnik und Informationstechnik',
                    short_label: 'FEIT',
                    aliases: ['electrical engineering and information technology'],
                    children: [
                        {
                            label: 'Institut für Elektrische Energiesysteme',
                            short_label: 'FEIT-IESY',
                            aliases: ['electric power network', 'institute of electrical power systems'],
                        },
                        {
                            label: 'Institut für Medizintechnik',
                            short_label: 'FEIT-IMT',
                            aliases: [
                                'chair of emc', 'institute for medical technology',
                                'theoretical electrical engineering', 'institute of medical technology',
                            ],
                        },
                        {
                            label: 'Institut für Automatisierungstechnik',
                            short_label: 'FEIT-IFAT',
                            aliases: ['institute of automation technology', 'systems theory and control engineering'],
                        },
                        {
                            label: 'Institut für Informations- und Kommunikationstechnik',
                            short_label: 'FEIT-IIKT',
                            aliases: [
                                'mobile dialog systems', 'high frequency and communication technology',
                                'microwave and communication engineering', 'iikt',
                                'institute for information and communication technology',
                                'institute for information technology and communications',
                                'high frequency engineering', 'integrated electronic systems',
                                'cognitive systems', 'neuro-information technology',
                            ],
                        },
                    ],
                },
                {
                    label: 'Fakultät für Naturwissenschaften',
                    short_label: 'FNW',
                    aliases: ['faculty of natural science'],
                    children: [
                        {
                            label: 'Institut für Physik',
                            short_label: 'FNW-IfP',
                            aliases: ['institute for physics', 'biomedical magnetic resonance', 'institute of physics'],
                        },
                        {
                            label: 'Institut für Psychologie',
                            short_label: 'FNW-IPSY',
                            aliases: [
                                'institute of psychology', 'department of psychology', 'institute for psychology',
                                'biological psychology', 'biopsychology', 'umweltpsychologie',
                            ],
                        },
                        {
                            label: 'Institut für Biologie',
                            short_label: 'FNW-IBIO',
                            aliases: ['institute for biology', 'institute of biology'],
                        },
                    ],
                },
                {
                    label: 'Fakultät für Humanwissenschaften',
                    short_label: 'FHW',
                    aliases: ['humanities', 'humanwissenschaft'],
                    children: [
                        {
                            label: 'Institut I: Bildung, Beruf und Medien',
                            short_label: 'FHW-INST I',
                            aliases: ['institute i', 'betriebspädagogik'],
                        },
                        {
                            label: 'Institut II: Gesellschaftswissenschaften',
                            short_label: 'FHW-INST II',
                            aliases: [
                                'institute ii', 'political science', 'politikwissenschaft', 'gesellschaftswissenschaft',
                                'sociology', 'soziologie', 'international relations', 'peace and conflict', 'bereich für geschichte',
                                'fachbereich geschichte', 'institute of social sciences',
                            ],
                        },
                        {
                            label: 'Institut III: Philologien, Philosophie, Sportwissenschaft',
                            short_label: 'FHW-INST III',
                            aliases: ['institute iii', 'sport science', 'sportwissenschaft', 'philosoph', 'philolog', 'movement science'],
                        },
                        { label: 'Zentrum für Sozialweltforschung und Methodenentwicklung', short_label: 'FHW-ZSM' },
                    ],
                },
            ],
        },
        {
            label: 'Fakultät für Medizin',
            short_label: 'FME',
            aliases: [
                'akutmedizin', 'ambulan', 'anatom', 'arbeitsmedizin', 'ardiolog', 'audiol', 'brain science',
                'chirurg', 'clinic', 'dermatolog', 'diabetes', 'diabetolog', 'entzündungsforschung',
                'fehlbildungsmonitor', 'gastroenterolog', 'general practice', 'gynecolog', 'haematolog',
                'hematolog', 'hospital', 'image guided therapy', 'immunolog', 'inflammation',
                'internal medicine', 'klinik', 'mars', 'medical faculty', 'medicine',
                'medizinische fakultät', 'neurobehavior', 'neurolog', 'neuroradiolog', 'notaufnahme',
                'obstetrics', 'oncolog', 'ophthalmolog', 'orthop', 'otorhinolaryngolog', 'paediatr',
                'patholog', 'pediatr', 'pharma', 'physiolog', 'pneumonolog', 'psychiatr', 'psychosomat',
                'radiation', 'radiolog', 'rheumatolog', 'social medicine', 'surger', 'toxikolog',
                'translational regenerative medicine', 'urolog', 'medical data science', 'operativen medizin',
                'sozialmedizin und gesundheitssystemforschung',
            ],
        },
    ],
};
