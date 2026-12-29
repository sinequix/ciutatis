/** Bilingual copy for the public marketing shell and its views. */
export const copy = {
  en: {
    nav: {
      product: "Product",
      public: "Public",
      govops: "GovOps",
      scrutiny: "Scrutiny",
      explore: "Explore",
      argentina: "Argentina",
      economy: "Economy",
      portal: "Portal",
      collaborate: "Collaborate",
      features: "Features",
      "how-it-works": "How it works",
      "for-governments": "For governments",
      "for-citizens": "For citizens",
      account: "Account",
      home: "Home",
      region: "",
      github: "GitHub",
      signIn: "Sign in",
      operatorSignIn: "Operator sign in",
      langSwitch: "ES",
      langSwitchLabel: "Ver esta página en español",
      menu: "Menu",
      close: "Close",
      country: "Country",
      countryCurrent: (name: string) => `Country: ${name}`,
      countryOpen: "Provinces and municipios",
      comingSoon: "Coming soon",
    },
    home: {
      eyebrow: "Open source GovOps",
      title: "The open source GovOps platform, fully powered by AI.",
      subtitle:
        "Ciutatis combines institution operations, AI-assisted execution, budget controls, and public accountability in one civic coordination platform — and opens public data, starting with the Argentine economy.",
      ctaPrimary: "Explore GovOps",
      ctaSecondary: "See the Argentine economy",
    },
    economy: {
      eyebrow: "Argentine economy",
      title: "The published series, with the definition beside the number.",
      subtitle:
        "A public panel with more than 300 series and over half a million observations from the BCRA, INDEC, the Ministry of Economy, the IMF, and the World Bank. Every number carries its formula, its source, and its date. Where there is more than one definition, they sit side by side.",
      cta: "Open the economy panel",
      viewsLabel: "Go straight to a view",
      features: [
        {
          title: "Definitions side by side",
          body: "Gross and net reserves, the official dollar and the parallel ones, the primary and the financial balance. The panel does not pick one: it shows how you get from one to the other.",
        },
        {
          title: "Timeline and comparison",
          body: "Choose the period on a timeline that marks each presidency, and compare up to four dates across the whole panel.",
        },
        {
          title: "Debt and auctions",
          body: "The stock of debt, the maturity profile, and the results of the Treasury's auctions since 2017.",
        },
        {
          title: "Crosses and forecasts",
          body: "Correlations, regressions, and event studies between two series, and a forecast drawn on the chart with its interval.",
        },
        {
          title: "A guide that answers",
          body: "Ask in your own words why two definitions differ or where a number comes from, or ask it to change a chart.",
        },
        {
          title: "Your own panel",
          body: "Add, remove, and arrange widgets. The draft stays in your browser, a link shares it, and an account saves it.",
        },
      ],
      municipal: {
        tag: "Municipal finances",
        title: "The accounts of each municipio, too.",
        body: "For the 135 municipios of the Province of Buenos Aires: population, transfers from the Province, and decentralized taxes, with a comparison between municipios. Each figure names its dataset and its license.",
        cta: "Browse provinces and municipios",
      },
    },
    distinction: {
      eyebrow: "Three public surfaces, one platform",
      title: "Explore the data, work with your government, or contribute documents.",
      subtitle:
        "Ciutatis keeps its public surfaces deliberately separate: a read-only data explorer for accountability, a portal where citizens act, and an open intake for contributing public documents.",
      explore: {
        tag: "Public Scrutiny",
        title: "Explore public data",
        body: "A read-only data explorer. Search institutions and places, inspect public requests, and follow institutional activity — no account needed.",
        cta: "Explore public data",
      },
      contribute: {
        tag: "Collaborate",
        title: "Contribute documents",
        body: "Drop a public government document. We recognise ones we already have and parse new ones into searchable, grounded data.",
        cta: "Contribute a document",
      },
      act: {
        tag: "Public Portal",
        title: "Work with your government",
        body: "Find your institution, submit and track public requests, and claim or work with your government online.",
        cta: "Open the portal",
      },
    },
    govops: {
      eyebrow: "GovOps layer",
      title: "Run public institutions with operational clarity.",
      subtitle:
        "Bring departments, objectives, AI agents, budgets, approvals, and audit logs into one governable operating layer.",
      cards: [
        {
          eyebrow: "01 / Operations",
          title: "Institutional work control",
          description:
            "Tasks, objectives, agents, and departments stay connected so work keeps institutional context instead of becoming disconnected tickets.",
        },
        {
          eyebrow: "02 / Governance",
          title: "Approvals and boundaries",
          description:
            "Operator approval gates, company scoping, budget hard stops, and activity logs preserve institutional control.",
        },
        {
          eyebrow: "03 / AI execution",
          title: "AI-powered by design",
          description:
            "Use AI agents as accountable operational channels while Ciutatis manages ownership, cost, context, and traceability.",
        },
      ],
    },
    explore: {
      eyebrow: "Civic map",
      title: "Explore cities and institutions on the map.",
      subtitle:
        "Search municipalities, places, and public institutions. See real administrative boundaries from OpenStreetMap, what's already on Ciutatis, and claim the places that aren't yet.",
      searchLabel: "Search the civic map",
      searchPlaceholder: "Search a city, municipality, or institution...",
      loading: "Searching...",
      empty: "No places or institutions found.",
      emptyFiltered: "No places match these filters. Clear the filters or try another name.",
      emptyFiscal: "No listed place has published fiscal data. Search a Buenos Aires municipio, or clear the filters.",
      fiscalError: "Published fiscal coverage could not be loaded. Type filters still work.",
      institutionsHidden: "Institutions stay hidden while a type or fiscal filter is on.",
      placesGroup: "Places",
      institutionsGroup: "Institutions",
      inCiutatis: "In Ciutatis",
      notInCiutatis: "Not yet in Ciutatis",
      claim: "Claim this place",
      creating: "Creating...",
      openPlace: "Open public site",
      openInstitution: "Open portal",
      mapHint: "Select a result to see its boundary on the map.",
    },
    scrutiny: {
      eyebrow: "Public data explorer",
      title: "Explore public government data.",
      subtitle:
        "Public Scrutiny is a read-only explorer for civic accountability. Search public institutions and places, then open their public surface — kept separate from internal operations.",
      searchLabel: "Find public institutions",
      searchPlaceholder: "Search cities, governments, councils...",
      empty: "No public places or institutions found.",
      loading: "Searching public index...",
      error: "Could not load public search.",
      institutionKind: "Institution",
      placeKind: "Place",
      openPlace: "Open public site",
      openInstitution: "Open portal",
      mapCta: "See places on the civic map",
      liveTag: "Live",
      roadmapTag: "On the roadmap",
      live: {
        title: "Institution & place search",
        body: "Query the public index of institutions and places in real time and jump straight to their public surface.",
      },
      liveDataTag: "Public data you can read today",
      liveData: [
        {
          title: "Argentine economy",
          body: "More than 300 published series on reserves, the dollar, prices, the fiscal accounts, and debt, each with its definition, its source, and its date.",
          cta: "Open the economy panel",
          to: "economy" as const,
        },
        {
          title: "Municipal finances",
          body: "Population, provincial transfers, and decentralized taxes of the 135 municipios of the Province of Buenos Aires, with a comparison between them.",
          cta: "Browse provinces and municipios",
          to: "argentina" as const,
        },
      ],
      roadmap: [
        {
          title: "Public request feeds",
          body: "Browse the public requests an institution has received and how they are progressing.",
        },
        {
          title: "Activity & evidence",
          body: "Follow institutional activity and the evidence attached to public work as the public data APIs expand.",
        },
      ],
    },
    portal: {
      eyebrow: "Public portal",
      title: "Work with your government.",
      subtitle:
        "The Public Portal is where citizens act. Find your institution, submit and track public requests, and claim or work with your government online.",
      steps: [
        {
          title: "Find your institution",
          body: "Use Public Scrutiny to search the public index and open your city, council, or government's public page.",
        },
        {
          title: "Submit or track a request",
          body: "Open public requests and follow their status. Existing request links stay routable for recovery tokens and shared URLs.",
        },
        {
          title: "Claim your government",
          body: "Operators can claim an institution from its public page to start running it on the GovOps layer.",
        },
      ],
      cta: "Find your institution",
    },
    collaborate: {
      eyebrow: "Collaborate",
      title: "Help build the public record.",
      subtitle:
        "Drop a public government document — a budget, ordinance, contract, or report. We check whether it's already part of the public record, and parse new ones into searchable, grounded data.",
      steps: [
        { title: "Drop a document", body: "Upload a PDF, spreadsheet, or text file. Public documents only — nothing private or personal." },
        { title: "We check for duplicates", body: "An exact copy we already have is recognised instantly, so the same document isn't processed twice." },
        { title: "New documents get parsed", body: "We extract agencies, money, dates, and ordinances with source references, and flag anything similar to what we already hold." },
      ],
      dropTitle: "Drop your document here",
      dropBody: "or click to choose a file",
      dropHint: "PDF, CSV, XLSX, or text · up to 10 MB",
      choose: "Choose file",
      uploading: "Checking and processing…",
      bucketNote: "Contributions go to a shared public pool for review. Please only upload documents that are already public.",
      result: {
        duplicateTitle: "We already have this document",
        duplicateBody: "An identical copy is already part of the public record — no need to process it again. Here's what we have on file:",
        newTitle: "Thanks — we've added this document",
        newBody: "We parsed and processed your document. Here's what we extracted:",
        pendingTitle: "Thanks — your contribution is queued for review",
        pendingBody: "We stored the document or link for a person to review. It is not parsed automatically yet.",
        classificationLabel: "Classified as",
        extractionsLabel: "What we found",
        noExtractions: "No structured facts were extracted from this document.",
        possibleDuplicatesLabel: "Possibly related documents we already have",
        another: "Contribute another",
      },
      errors: {
        generic: "Something went wrong processing that file. Please try again.",
        unconfigured: "Document parsing isn't available just yet. Please check back soon.",
        rateLimited: "Too many uploads from this connection. Please try again in a few minutes.",
        tooLarge: "That file is too large. The maximum is 10 MB.",
        type: "Unsupported file type. Upload a PDF, spreadsheet, or text document.",
        empty: "That file looks empty. Pick another and try again.",
      },
    },
    features: {
      eyebrow: "Features",
      title: "Everything Ciutatis does, in one platform.",
      subtitle:
        "An open source operating layer for public institutions, with a public layer for citizens — governed, auditable, and AI-powered by design.",
      groups: [
        {
          tag: "Operate",
          items: [
            { title: "Institutions & departments", body: "Model institutions, departments, and objectives so civic work keeps its structure and context." },
            { title: "Objectives & projects", body: "Drive work through objectives and projects with single-assignee ownership end to end." },
            { title: "Inbox & activity", body: "A working inbox and an activity timeline keep operators on top of what changed and why." },
          ],
        },
        {
          tag: "Govern",
          items: [
            { title: "Operator approvals", body: "Approval gates put a human in the loop before consequential actions execute." },
            { title: "Budgets & cost controls", body: "Track spend and enforce budget hard-stops so AI and operations stay within bounds." },
            { title: "Audit trails", body: "Every mutation is attributable and reviewable — auditable by default." },
          ],
        },
        {
          tag: "Automate",
          items: [
            { title: "Governed AI agents", body: "Run AI agents (Claude, Codex, Gemini, and more) as accountable, scoped operational channels." },
            { title: "Execution workspaces", body: "Give agents isolated workspaces with managed context, cost, and traceability." },
            { title: "Plugins", body: "Extend the platform with plugins that add surfaces and capabilities under the same governance." },
          ],
        },
        {
          tag: "Open up",
          items: [
            { title: "Public Scrutiny", body: "A read-only public data explorer for institutions and places — accountability without exposing internal operations." },
            { title: "Public Portal", body: "A citizen entry point to submit, track, and follow up on public requests." },
            { title: "Open source", body: "The whole platform is open source — inspect it, run it, and extend it." },
          ],
        },
      ],
    },
    howItWorks: {
      eyebrow: "How it works",
      title: "One accountable model, from objective to public record.",
      subtitle:
        "Ciutatis connects institutional structure, governed execution, and public visibility so civic work stays accountable end to end.",
      steps: [
        { eyebrow: "01", title: "Structure the institution", body: "Set up institutions, departments, and objectives. Work inherits institutional context instead of living in disconnected tickets." },
        { eyebrow: "02", title: "Execute with accountable channels", body: "Assign work to operators or governed AI agents. Single-assignee ownership keeps responsibility clear." },
        { eyebrow: "03", title: "Govern with approvals & budgets", body: "Approval gates, company scoping, and budget hard-stops keep consequential actions under control." },
        { eyebrow: "04", title: "Record everything", body: "Every action is logged and attributable, producing an audit trail that is reviewable by default." },
        { eyebrow: "05", title: "Publish a public layer", body: "Expose a read-only scrutiny explorer and a citizen portal — separate from internal operations, with enforced boundaries." },
      ],
    },
    forGovernments: {
      eyebrow: "For governments",
      title: "Operate with accountability, not just activity.",
      subtitle:
        "For public institutions and operators who need to coordinate real work, adopt AI safely, and stay accountable to the public.",
      points: [
        { title: "Coordinate real institutional work", body: "Departments, objectives, and projects keep work connected to institutional context — not scattered across tools." },
        { title: "Adopt AI without losing control", body: "AI agents act as scoped, accountable channels with managed cost, context, and traceability." },
        { title: "Enforce boundaries", body: "Operator approvals, company scoping, and budget hard-stops keep consequential actions inside guardrails." },
        { title: "Earn public trust", body: "Publish a trustworthy public layer that shows civic work without exposing internal operations." },
      ],
      cta: "See how it works",
    },
    forCitizens: {
      eyebrow: "For citizens",
      title: "Explore what your government does — and work with it.",
      subtitle:
        "Three public surfaces for citizens and watchdogs: explore public data, contribute documents, and act through the portal.",
      paths: [
        {
          tag: "Explore",
          title: "Public Scrutiny",
          body: "A read-only data explorer. Search public institutions and places and open their public surface — no account needed.",
          cta: "Explore public data",
          to: "scrutiny" as const,
        },
        {
          tag: "Contribute",
          title: "Collaborate",
          body: "Drop a public government document. We recognise ones we already have and parse new ones into searchable, grounded data.",
          cta: "Contribute a document",
          to: "collaborate" as const,
        },
        {
          tag: "Act",
          title: "Public Portal",
          body: "Find your institution, submit and track public requests, and work with your government online.",
          cta: "Open the portal",
          to: "portal" as const,
        },
      ],
    },
    account: {
      eyebrow: "Citizen account",
      title: "Track your requests and contributions.",
      subtitle:
        "A free citizen account lets you follow the public requests you submit and the documents you contribute. No operator role — just your own activity.",
      loading: "Loading…",
      greeting: "Signed in as",
      signOut: "Sign out",
      requestsTitle: "Your public requests",
      requestsEmpty: "No public requests yet. Requests you submit while signed in will appear here.",
      contributionsTitle: "Your contributions",
      contributionsEmpty: "No documents contributed yet.",
      contributeCta: "Contribute a document",
      statusDuplicate: "Already on file",
      statusIngested: "Added",
    },
    principles: {
      eyebrow: "Operating principles",
      cards: [
        { title: "Auditable by default", body: "Every mutation should be attributable, explainable, and reviewable." },
        { title: "Single-assignee execution", body: "Clear ownership keeps civic work from falling between bureaucratic cracks." },
        { title: "Strict authorization", body: "Public visibility and internal control remain separate layers with enforced boundaries." },
      ],
    },
    footer: "© 2026 Ciutatis. Open source civic infrastructure.",
  },
  es: {
    nav: {
      product: "Producto",
      public: "Público",
      govops: "GovOps",
      scrutiny: "Escrutinio",
      explore: "Explorá",
      argentina: "Argentina",
      economy: "Economía",
      portal: "Portal",
      collaborate: "Colaborá",
      features: "Funcionalidades",
      "how-it-works": "Cómo funciona",
      "for-governments": "Para gobiernos",
      "for-citizens": "Para ciudadanos",
      account: "Cuenta",
      home: "Inicio",
      region: "",
      github: "GitHub",
      signIn: "Ingresar",
      operatorSignIn: "Ingreso de operadores",
      langSwitch: "EN",
      langSwitchLabel: "View this page in English",
      menu: "Menú",
      close: "Cerrar",
      country: "País",
      countryCurrent: (name: string) => `País: ${name}`,
      countryOpen: "Provincias y municipios",
      comingSoon: "Próximamente",
    },
    home: {
      eyebrow: "GovOps de código abierto",
      title: "La plataforma GovOps de código abierto, completamente impulsada por IA.",
      subtitle:
        "Ciutatis combina operaciones institucionales, ejecución asistida por IA, control presupuestario y rendición pública de cuentas en una plataforma de coordinación cívica, y abre datos públicos, empezando por la economía argentina.",
      ctaPrimary: "Explorar GovOps",
      ctaSecondary: "Ver la economía argentina",
    },
    economy: {
      eyebrow: "Economía argentina",
      title: "Las series que se publican, con la definición al lado del número.",
      subtitle:
        "Un panel público con más de 300 series y más de medio millón de observaciones del BCRA, el INDEC, el Ministerio de Economía, el FMI y el Banco Mundial. Cada número lleva su fórmula, su fuente y su fecha. Cuando hay más de una definición, quedan una al lado de la otra.",
      cta: "Abrir el panel de economía",
      viewsLabel: "Entrá directo a una vista",
      features: [
        {
          title: "Definiciones lado a lado",
          body: "Reservas brutas y netas, el dólar oficial y los paralelos, el resultado primario y el financiero. El panel no elige una: muestra cómo se llega de una a otra.",
        },
        {
          title: "Línea de tiempo y comparación",
          body: "Elegí el período sobre una línea de tiempo que marca cada presidencia, y compará hasta cuatro fechas en todo el panel.",
        },
        {
          title: "Deuda y licitaciones",
          body: "El stock de deuda, el perfil de vencimientos y los resultados de las licitaciones del Tesoro desde 2017.",
        },
        {
          title: "Cruces y pronósticos",
          body: "Correlaciones, regresiones y estudios de eventos entre dos series, y un pronóstico dibujado sobre el gráfico con su intervalo.",
        },
        {
          title: "Una guía que responde",
          body: "Preguntale con tus palabras por qué dos definiciones dan distinto o de dónde sale un dato, o pedile que cambie un gráfico.",
        },
        {
          title: "Tu propio panel",
          body: "Agregá, quitá y ordená widgets. El borrador queda en tu navegador, un enlace lo comparte y una cuenta lo guarda.",
        },
      ],
      municipal: {
        tag: "Finanzas municipales",
        title: "También las cuentas de cada municipio.",
        body: "Para los 135 municipios de la provincia de Buenos Aires: población, transferencias de la Provincia y tributos descentralizados, con la comparación entre municipios. Cada cifra nombra su conjunto de datos y su licencia.",
        cta: "Recorrer provincias y municipios",
      },
    },
    distinction: {
      eyebrow: "Tres superficies públicas, una plataforma",
      title: "Explorá los datos, trabajá con tu gobierno o aportá documentos.",
      subtitle:
        "Ciutatis mantiene sus superficies públicas deliberadamente separadas: un explorador de datos de solo lectura para la rendición de cuentas, un portal donde la ciudadanía actúa, y una entrada abierta para aportar documentos públicos.",
      explore: {
        tag: "Escrutinio Público",
        title: "Explorá datos públicos",
        body: "Un explorador de datos de solo lectura. Buscá instituciones y lugares, inspeccioná pedidos públicos y seguí la actividad institucional — sin cuenta.",
        cta: "Explorar datos públicos",
      },
      contribute: {
        tag: "Colaborá",
        title: "Aportá documentos",
        body: "Subí un documento público del gobierno. Reconocemos los que ya tenemos y analizamos los nuevos en datos buscables y verificables.",
        cta: "Aportar un documento",
      },
      act: {
        tag: "Portal Público",
        title: "Trabajá con tu gobierno",
        body: "Encontrá tu institución, enviá y seguí pedidos públicos, y reclamá o trabajá con tu gobierno en línea.",
        cta: "Abrir el portal",
      },
    },
    govops: {
      eyebrow: "Capa GovOps",
      title: "Operá instituciones públicas con claridad operativa.",
      subtitle:
        "Reuní departamentos, objetivos, agentes de IA, presupuestos, aprobaciones y auditoría en una sola capa operativa gobernable.",
      cards: [
        {
          eyebrow: "01 / Operaciones",
          title: "Control del trabajo institucional",
          description:
            "Tareas, objetivos, agentes y departamentos permanecen conectados para conservar contexto institucional.",
        },
        {
          eyebrow: "02 / Gobernanza",
          title: "Aprobaciones y límites",
          description:
            "Aprobaciones, alcance por institución, topes presupuestarios y registros de actividad preservan el control.",
        },
        {
          eyebrow: "03 / Ejecución IA",
          title: "Impulsado por IA desde el diseño",
          description:
            "Usá agentes de IA como canales operativos responsables mientras Ciutatis gestiona propiedad, costo, contexto y trazabilidad.",
        },
      ],
    },
    explore: {
      eyebrow: "Mapa cívico",
      title: "Explorá ciudades e instituciones en el mapa.",
      subtitle:
        "Buscá municipios, lugares e instituciones públicas. Mirá límites administrativos reales de OpenStreetMap, qué ya está en Ciutatis y reclamá los lugares que todavía faltan.",
      searchLabel: "Buscar en el mapa cívico",
      searchPlaceholder: "Buscá una ciudad, municipio o institución...",
      loading: "Buscando...",
      empty: "No se encontraron lugares o instituciones.",
      emptyFiltered: "Ningún lugar coincide con estos filtros. Limpiá los filtros o probá otro nombre.",
      emptyFiscal: "Ningún lugar listado tiene datos fiscales publicados. Buscá un municipio bonaerense o limpiá los filtros.",
      fiscalError: "No se pudo cargar la cobertura fiscal publicada. Los filtros de tipo siguen funcionando.",
      institutionsHidden: "Las instituciones quedan ocultas mientras hay un filtro de tipo o de cobertura fiscal.",
      placesGroup: "Lugares",
      institutionsGroup: "Instituciones",
      inCiutatis: "En Ciutatis",
      notInCiutatis: "Aún no en Ciutatis",
      claim: "Reclamar este lugar",
      creating: "Creando...",
      openPlace: "Abrir sitio público",
      openInstitution: "Abrir portal",
      mapHint: "Elegí un resultado para ver su límite en el mapa.",
    },
    scrutiny: {
      eyebrow: "Explorador de datos públicos",
      title: "Explorá datos públicos del gobierno.",
      subtitle:
        "Escrutinio Público es un explorador de solo lectura para la rendición de cuentas. Buscá instituciones y lugares públicos y abrí su superficie pública — separada de la operación interna.",
      searchLabel: "Encontrar instituciones públicas",
      searchPlaceholder: "Buscar ciudades, gobiernos, concejos...",
      empty: "No se encontraron lugares o instituciones públicas.",
      loading: "Buscando en el índice público...",
      error: "No se pudo cargar la búsqueda pública.",
      institutionKind: "Institución",
      placeKind: "Lugar",
      openPlace: "Abrir sitio público",
      openInstitution: "Abrir portal",
      mapCta: "Ver lugares en el mapa cívico",
      liveTag: "En vivo",
      roadmapTag: "En el roadmap",
      live: {
        title: "Búsqueda de instituciones y lugares",
        body: "Consultá el índice público de instituciones y lugares en tiempo real y entrá directo a su superficie pública.",
      },
      liveDataTag: "Datos públicos que ya podés leer",
      liveData: [
        {
          title: "Economía argentina",
          body: "Más de 300 series publicadas sobre reservas, dólar, precios, cuentas fiscales y deuda, cada una con su definición, su fuente y su fecha.",
          cta: "Abrir el panel de economía",
          to: "economy" as const,
        },
        {
          title: "Finanzas municipales",
          body: "Población, transferencias de la Provincia y tributos descentralizados de los 135 municipios de la provincia de Buenos Aires, con la comparación entre ellos.",
          cta: "Recorrer provincias y municipios",
          to: "argentina" as const,
        },
      ],
      roadmap: [
        {
          title: "Flujos de pedidos públicos",
          body: "Explorá los pedidos públicos que recibió una institución y cómo avanzan.",
        },
        {
          title: "Actividad y evidencia",
          body: "Seguí la actividad institucional y la evidencia del trabajo público a medida que crecen las APIs de datos públicos.",
        },
      ],
    },
    portal: {
      eyebrow: "Portal público",
      title: "Trabajá con tu gobierno.",
      subtitle:
        "El Portal Público es donde la ciudadanía actúa. Encontrá tu institución, enviá y seguí pedidos públicos, y reclamá o trabajá con tu gobierno en línea.",
      steps: [
        {
          title: "Encontrá tu institución",
          body: "Usá Escrutinio Público para buscar en el índice y abrir la página pública de tu ciudad, concejo o gobierno.",
        },
        {
          title: "Enviá o seguí un pedido",
          body: "Abrí pedidos públicos y seguí su estado. Los enlaces de pedidos existentes siguen siendo accesibles para tokens de recuperación y URLs compartidas.",
        },
        {
          title: "Reclamá tu gobierno",
          body: "Los operadores pueden reclamar una institución desde su página pública para empezar a operarla en la capa GovOps.",
        },
      ],
      cta: "Encontrá tu institución",
    },
    collaborate: {
      eyebrow: "Colaborá",
      title: "Ayudá a construir el registro público.",
      subtitle:
        "Subí un documento público del gobierno — un presupuesto, ordenanza, contrato o informe. Verificamos si ya forma parte del registro público y analizamos los nuevos en datos buscables y verificables.",
      steps: [
        { title: "Subí un documento", body: "Cargá un PDF, planilla o archivo de texto. Solo documentos públicos — nada privado ni personal." },
        { title: "Verificamos duplicados", body: "Si ya tenemos una copia idéntica, se reconoce al instante y no se procesa dos veces." },
        { title: "Los nuevos se analizan", body: "Extraemos organismos, montos, fechas y ordenanzas con referencias a la fuente, y marcamos lo que se parece a lo que ya tenemos." },
      ],
      dropTitle: "Soltá tu documento acá",
      dropBody: "o hacé clic para elegir un archivo",
      dropHint: "PDF, CSV, XLSX o texto · hasta 10 MB",
      choose: "Elegir archivo",
      uploading: "Verificando y procesando…",
      bucketNote: "Las contribuciones van a un fondo público compartido para revisión. Subí solo documentos que ya sean públicos.",
      result: {
        duplicateTitle: "Ya tenemos este documento",
        duplicateBody: "Ya existe una copia idéntica en el registro público — no hace falta procesarlo de nuevo. Esto es lo que tenemos:",
        newTitle: "¡Gracias! Agregamos este documento",
        newBody: "Analizamos y procesamos tu documento. Esto es lo que extrajimos:",
        pendingTitle: "Gracias — tu aporte quedó en revisión",
        pendingBody: "Guardamos el documento o enlace para que una persona lo revise. Todavía no se analiza de forma automática.",
        classificationLabel: "Clasificado como",
        extractionsLabel: "Qué encontramos",
        noExtractions: "No se extrajeron datos estructurados de este documento.",
        possibleDuplicatesLabel: "Documentos posiblemente relacionados que ya tenemos",
        another: "Aportar otro",
      },
      errors: {
        generic: "Algo salió mal al procesar el archivo. Probá de nuevo.",
        unconfigured: "El análisis de documentos todavía no está disponible. Volvé pronto.",
        rateLimited: "Demasiadas subidas desde esta conexión. Probá de nuevo en unos minutos.",
        tooLarge: "El archivo es demasiado grande. El máximo es 10 MB.",
        type: "Tipo de archivo no admitido. Subí un PDF, planilla o documento de texto.",
        empty: "El archivo parece vacío. Elegí otro e intentá de nuevo.",
      },
    },
    features: {
      eyebrow: "Funcionalidades",
      title: "Todo lo que hace Ciutatis, en una plataforma.",
      subtitle:
        "Una capa operativa de código abierto para instituciones públicas, con una capa pública para la ciudadanía — gobernada, auditable e impulsada por IA.",
      groups: [
        {
          tag: "Operar",
          items: [
            { title: "Instituciones y áreas", body: "Modelá instituciones, áreas y objetivos para que el trabajo cívico conserve su estructura y contexto." },
            { title: "Objetivos y proyectos", body: "Impulsá el trabajo con objetivos y proyectos con responsable único de punta a punta." },
            { title: "Inbox y actividad", body: "Un inbox de trabajo y una línea de tiempo mantienen a los operadores al tanto de qué cambió y por qué." },
          ],
        },
        {
          tag: "Gobernar",
          items: [
            { title: "Aprobaciones de operador", body: "Las aprobaciones ponen una persona en el ciclo antes de ejecutar acciones consecuentes." },
            { title: "Presupuestos y control de costos", body: "Seguí el gasto y aplicá topes de presupuesto para que IA y operaciones se mantengan dentro de límites." },
            { title: "Auditoría", body: "Cada mutación es atribuible y revisable — auditable por defecto." },
          ],
        },
        {
          tag: "Automatizar",
          items: [
            { title: "Agentes de IA gobernados", body: "Ejecutá agentes de IA (Claude, Codex, Gemini y más) como canales operativos responsables y acotados." },
            { title: "Workspaces de ejecución", body: "Dales a los agentes workspaces aislados con contexto, costo y trazabilidad gestionados." },
            { title: "Plugins", body: "Extendé la plataforma con plugins que agregan superficies y capacidades bajo la misma gobernanza." },
          ],
        },
        {
          tag: "Abrir",
          items: [
            { title: "Escrutinio Público", body: "Un explorador público de datos de solo lectura para instituciones y lugares — rendición de cuentas sin exponer la operación interna." },
            { title: "Portal Público", body: "Un punto de entrada ciudadano para enviar, seguir y dar continuidad a pedidos públicos." },
            { title: "Código abierto", body: "Toda la plataforma es de código abierto — inspeccionala, ejecutala y extendela." },
          ],
        },
      ],
    },
    howItWorks: {
      eyebrow: "Cómo funciona",
      title: "Un modelo responsable, del objetivo al registro público.",
      subtitle:
        "Ciutatis conecta estructura institucional, ejecución gobernada y visibilidad pública para que el trabajo cívico sea responsable de extremo a extremo.",
      steps: [
        { eyebrow: "01", title: "Estructurá la institución", body: "Configurá instituciones, áreas y objetivos. El trabajo hereda contexto institucional en vez de vivir en tickets sueltos." },
        { eyebrow: "02", title: "Ejecutá con canales responsables", body: "Asigná trabajo a operadores o agentes de IA gobernados. El responsable único mantiene la responsabilidad clara." },
        { eyebrow: "03", title: "Goberná con aprobaciones y presupuestos", body: "Aprobaciones, alcance por institución y topes de presupuesto mantienen bajo control las acciones consecuentes." },
        { eyebrow: "04", title: "Registrá todo", body: "Cada acción queda registrada y es atribuible, produciendo una auditoría revisable por defecto." },
        { eyebrow: "05", title: "Publicá una capa pública", body: "Exponé un explorador de escrutinio de solo lectura y un portal ciudadano — separados de la operación interna, con límites aplicados." },
      ],
    },
    forGovernments: {
      eyebrow: "Para gobiernos",
      title: "Operá con rendición de cuentas, no solo con actividad.",
      subtitle:
        "Para instituciones públicas y operadores que necesitan coordinar trabajo real, adoptar IA de forma segura y rendir cuentas al público.",
      points: [
        { title: "Coordiná trabajo institucional real", body: "Áreas, objetivos y proyectos mantienen el trabajo conectado al contexto institucional — no disperso en herramientas." },
        { title: "Adoptá IA sin perder el control", body: "Los agentes de IA actúan como canales acotados y responsables con costo, contexto y trazabilidad gestionados." },
        { title: "Aplicá límites", body: "Aprobaciones de operador, alcance por institución y topes de presupuesto mantienen las acciones dentro de guardas." },
        { title: "Ganá confianza pública", body: "Publicá una capa pública confiable que muestra el trabajo cívico sin exponer la operación interna." },
      ],
      cta: "Ver cómo funciona",
    },
    forCitizens: {
      eyebrow: "Para ciudadanos",
      title: "Explorá lo que hace tu gobierno — y trabajá con él.",
      subtitle:
        "Tres superficies públicas para ciudadanía y observadores: explorar datos públicos, aportar documentos, y actuar a través del portal.",
      paths: [
        {
          tag: "Explorar",
          title: "Escrutinio Público",
          body: "Un explorador de datos de solo lectura. Buscá instituciones y lugares públicos y abrí su superficie pública — sin cuenta.",
          cta: "Explorar datos públicos",
          to: "scrutiny" as const,
        },
        {
          tag: "Aportar",
          title: "Colaborá",
          body: "Subí un documento público del gobierno. Reconocemos los que ya tenemos y analizamos los nuevos en datos buscables y verificables.",
          cta: "Aportar un documento",
          to: "collaborate" as const,
        },
        {
          tag: "Actuar",
          title: "Portal Público",
          body: "Encontrá tu institución, enviá y seguí pedidos públicos, y trabajá con tu gobierno en línea.",
          cta: "Abrir el portal",
          to: "portal" as const,
        },
      ],
    },
    account: {
      eyebrow: "Cuenta ciudadana",
      title: "Seguí tus pedidos y aportes.",
      subtitle:
        "Una cuenta ciudadana gratuita te deja seguir los pedidos públicos que enviás y los documentos que aportás. Sin rol de operador — solo tu actividad.",
      loading: "Cargando…",
      greeting: "Sesión iniciada como",
      signOut: "Cerrar sesión",
      requestsTitle: "Tus pedidos públicos",
      requestsEmpty: "Todavía no enviaste pedidos públicos. Los que envíes con sesión iniciada aparecerán acá.",
      contributionsTitle: "Tus aportes",
      contributionsEmpty: "Todavía no aportaste documentos.",
      contributeCta: "Aportar un documento",
      statusDuplicate: "Ya registrado",
      statusIngested: "Agregado",
    },
    principles: {
      eyebrow: "Principios operativos",
      cards: [
        { title: "Auditable por defecto", body: "Cada mutación debe ser atribuible, explicable y revisable." },
        { title: "Ejecución con responsable único", body: "La propiedad clara evita que el trabajo cívico se pierda entre áreas." },
        { title: "Autorización estricta", body: "Visibilidad pública y control interno son capas separadas con límites aplicados." },
      ],
    },
    footer: "© 2026 Ciutatis. Infraestructura cívica de código abierto.",
  },
} as const;
