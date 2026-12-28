/// The phrases that steer how a message is read. Words that name groceries are in `Groceries`.
enum MessageWords {
    enum Cue: Sendable {
        /// What follows is being asked for: "can you get", "we're out of".
        case wanted
        /// What follows shouldn't be bought: "we already have", "don't get".
        case unwanted
        /// A new thought starts: "can you", "do you".
        case opening
        /// Not about what to buy until another cue or the end of the sentence: "so I can bake".
        case aside
        /// Not about what to buy until the next comma or "and": "on your way home".
        case detour
        /// Separates items: "and", "also".
        case join
        /// Separates items without ending a detour, as "tonight" does in "for dinner tonight and".
        case softJoin
        case but
    }

    static let english = PhraseTable<Cue>([
        (
            .wanted,
            """
            get, grab, buy, pick up, pick, pick me up, pick us up, need, needs, needed, wants, bring, bring home, add, order, purchase, snag, stock up on,
            i want, we want, id like, i would like, id love, we could use, i could use, could use, out of, all out of, almost out of,
            low on, running low on, ran out of, run out of, running out of, dont forget, do not forget, dont forget to get, remember, make sure to get,
            find, if they have, if theyve got, if they have any, if theres, if there are, if there is, if you see, if you find,
            dont think we have, dont think we have any, have no, have no more, no more, theres no, there is no, there are no, there isnt any, there arent any, there isnt, we dont have,
            i dont have, we dont have any, i dont have any, dont have any, how about, what about, to get, to buy, to grab, to pick up,
            replace, restock
            """
        ),
        (
            .unwanted,
            """
            dont need, do not need, dont need any, dont get, do not get, dont buy, do not buy, dont bring, dont want, dont grab, dont pick up,
            dont worry about, no need for, no need to get, no need to buy, didnt get, didnt need, wont need, not, but not, no, skip, forget, forget about,
            never mind, nevermind, nvm, instead of, except, except for, we have, i have, we still have, we already have, i already have, i still have,
            already have, still have, have enough, have plenty of, plenty of, do we have, do you have, already got, already bought, i got, we got, i bought,
            we bought, you got, you bought, did you get, did you buy, did you grab, did you pick up, im getting, im buying, ill get, ill grab, ill buy, ill pick up, ill bring, i will get, i can get, i can grab,
            i just got, i just bought, just got, just bought, dont, do not, no longer need
            """
        ),
        (
            .opening,
            """
            can you, can u, can we, can i, can someone, can anyone, can he, can she, can they, could you, could u, would you, would u, will you, will u,
            do you, did you, are you, were you, have you, let me, let us, let you, going to get, gonna get
            """
        ),
        (.aside, "so, because, cuz, bc, since, in case, although, to make, to go with, making, unless, how, why, whether"),
        (
            .detour,
            """
            on your way, on the way, on my way, on ur way, on way, when, whenever, while, if, once, before, after, until, to the list, to the grocery list,
            to the shopping list, to my list, to your list, to our list, to list, to the cart, that, which, where, who,
            for the, for me, for my, for us, for our, for your, for him, for her, for his, for them, for this, for that, for dinner, for lunch, for breakfast,
            for brunch, for dessert, for snack, for tonight, for tonights, for tomorrow, for tomorrows, for today, for later, for work, for school,
            for everyone, for everybody, for mom, for dad, for grandma, for grandpa, for christmas, for thanksgiving, for monday, for tuesday, for wednesday,
            for thursday, for friday, for saturday, for sunday, for next, for a, for an, from, at, at the, in the, in my, in our, in your, on the, on my,
            thanks, thank you, thank u, thx, ty, tysm, love you, love u, love ya, luv u, see you, see u, talk to you
            """
        ),
        (.join, "and, n, plus, also, then, additionally, as well as, along with, and also, and then, or if, otherwise"),
        (
            .softJoin,
            """
            please, pls, plz, pretty please, too, as well, again, though, tonight, today, tomorrow, tmrw, asap, now, right now, rn, soon, this week,
            this weekend, this morning, this afternoon, this evening, next week, maybe, perhaps, possibly, left, if possible, when possible, would be great, would be nice, would be good,
            would be awesome, would be perfect, lol, haha,
            hahaha, lmao, babe, baby girl, bro, dude, xo, xoxo
            """
        ),
        (.but, "but, just"),
    ])

    static let spanish = PhraseTable<Cue>([
        (
            .wanted,
            """
            compra, compras, comprar, compre, comprame, compranos, comprarme, comprarnos, trae, traes, traer, traeme, traenos, traerme, traernos, traiga,
            me traes, necesito, necesitamos, necesita, se necesita, se necesitan, ocupo, ocupamos, falta, faltan, nos falta, nos faltan, me falta, me faltan,
            hace falta, hacen falta, nos hace falta, nos hacen falta, se acabo, se acabaron, se nos acabo, se nos acabaron, ya se acabo, ya se acabaron,
            nos quedamos sin, me quede sin, ya no hay, ya no tenemos, no hay, no tenemos, no queda, no quedan, ya no queda, ya no quedan, no olvides, no te olvides de,
            no se te olvide, no se te olviden, agarra, agarrame, consigue, consigueme, recoge, pasa por, quiero, queremos, te encargo, te encargamos,
            agrega, anade, apunta, si hay, si tienen, si ves
            """
        ),
        (
            .unwanted,
            """
            no compres, no traigas, no necesitamos, no necesito, no hace falta, no hacen falta, no ocupamos, no, hay, ya hay, todavia hay, aun hay, tenemos,
            ya tenemos, todavia tenemos, aun tenemos, tengo, ya tengo, todavia tengo, ya compre, ya compramos, compre ya, en lugar de, en vez de, menos, excepto
            """
        ),
        (.opening, "puedes, me puedes, nos puedes, podrias, me podrias, nos podrias, puede, vas a, me haces, hazme"),
        (.aside, "porque, asi que, por si, hasta que, ya que, para hacer, para que, voy a hacer"),
        (
            .detour,
            """
            cuando, si, que, donde, mientras, de camino, de regreso, de paso, camino a, al regresar, al salir, al volver, antes de, despues de, en la, en el, en mi,
            del super, del mercado, de la tienda, de la casa, para la, para el, para las, para los, para mi, para hoy, para manana, para la cena, para cenar, para comer,
            para desayunar, para esta, para este, para nosotros, para ti, gracias, muchas gracias, mil gracias, te quiero, te amo, a la, al super
            """
        ),
        (.join, "y, e, ni, ademas, luego, y tambien, asi como"),
        (.softJoin, "porfa, porfis, por favor, porfavor, tambien, hoy, manana, ahorita, ahora, tal vez, quizas, si puedes, si se puede, amor, mi amor, jaja, jajaja"),
        (.but, "pero, solo, solamente, nomas"),
    ])

    /// Items with words inside them that would otherwise split them.
    static let unbreakable = PhraseTable<Bool>([
        (
            true,
            """
            half and half, half n half, mac and cheese, mac n cheese, macaroni and cheese, mac y queso, salt and vinegar chips, sour cream and onion,
            sweet and sour, cookies and cream, bread and butter pickles, pork and beans, franks and beans, head and shoulders, arm and hammer, ben and jerrys,
            oil and vinegar dressing, shake and bake, surf and turf, black and tan, johnson and johnson, corn on the cob, i cant believe its not butter, no bake cookies,
            everything bagel, everything bagels, everything bagel seasoning, kind bar, kind bars, one a day, baby back ribs, birthday cake, birthday card,
            birthday cards, birthday candles, food for the dog, food for the cat, comida para el perro, comida para el gato, comida para los perros,
            comida para los gatos, no salt, to go cups, to go boxes, to go containers, all in one, ready to eat, order of, out of office
            """
        )
    ])

    /// Said on the way to the name, so they aren't part of it: "some more milk".
    static let fillers: Set = [
        "for", "a", "an", "the", "some", "any", "more", "another", "extra", "my", "our", "your", "his", "her", "their", "these",
        "those", "that", "this", "me", "us", "like", "bit", "of", "or", "both", "maybe", "um", "uh", "ooh", "oh", "ok", "okay",
    ]
    static let spanishFillers: Set = [
        "un", "una", "unos", "unas", "el", "la", "los", "las", "mas", "otro", "otra", "otros", "otras", "algo", "poco",
        "poquito", "poca", "de", "mi", "tu", "nos", "me", "lo", "tantito", "tantita",
    ]
    /// Left dangling when a sentence is split after a name: "pick some milk up".
    static let danglers: Set = ["or", "of", "the", "up", "for", "with", "in", "on", "de", "con", "para", "la", "el"]
    /// Words that tie two groceries into one item: "tuna in oil", "chips or pretzels".
    static let connectors: Set = ["or", "o", "with", "without", "in", "for", "of", "con", "sin", "de", "del", "al", "en", "para"]
    /// "La Croix" and friends.
    static let namesAfterArticles: Set = ["croix", "choy", "victoria", "costena", "morena"]

    /// Words nobody uses to name groceries, so text with them is conversation.
    static let conversation: Set = [
        "i", "im", "ill", "id", "ive", "u", "ur", "you", "youre", "youll", "youve", "he", "hes", "she", "shes", "they",
        "theyre", "theyll", "we", "were", "well", "weve", "me", "us", "it", "its", "this", "that", "thats", "what", "whats",
        "where", "wheres", "how", "hows", "why", "who", "whos", "is", "isnt", "are", "arent", "was", "wasnt", "be", "been",
        "being", "am", "has", "had", "have", "havent", "having", "do", "does", "did", "done", "doing", "doesnt", "didnt",
        "cant", "cannot", "could", "couldnt", "should", "shouldnt", "would", "wouldnt", "will", "wont", "might", "may",
        "must", "gonna", "wanna", "gotta", "going", "go", "goes", "gone", "went", "come", "comes", "coming", "came", "see",
        "saw", "think", "thought", "know", "knew", "let", "lets", "say", "said", "says", "tell", "told", "ask", "asked",
        "call", "called", "calling", "text", "texted", "meet", "meeting", "leave", "leaving", "stop", "stopping", "swing",
        "run", "running", "ran", "work", "working", "works", "home", "house", "store", "market", "supermarket", "shop",
        "shopping", "groceries", "grocery", "list", "love", "miss", "hope", "sorry", "yes", "yeah", "yep", "yup", "yea",
        "nope", "nah", "hi", "hey", "heyy", "hello", "morning", "night", "evening", "afternoon", "day", "week", "weekend",
        "month", "later", "early", "late", "minute", "minutes", "min", "mins", "hour", "hours", "time", "here", "there",
        "theres", "back", "out", "off", "to", "by", "very", "really", "much", "many", "about", "omg", "btw", "fyi", "idk",
        "good", "great", "nice", "cool", "perfect", "awesome", "sounds", "sure", "actually", "probably", "almost",
        "already", "still", "ever", "never", "always", "everything", "something", "anything", "nothing", "someone",
        "everyone", "anyone", "stuff", "things", "thing", "one", "ones", "other", "else", "than", "only", "as", "into",
        "over", "want", "wants", "wanted", "getting", "got", "gets", "forgot", "help", "talk", "talking", "eat", "eating",
        "ate", "make", "made", "cook", "bake", "feel", "feeling", "happy", "birthday", "guess", "looks", "look", "looking",
        "happen", "happened", "waiting", "wait", "ready", "either", "whatever", "sick", "busy", "tired", "hungry", "money",
        "cost", "costs", "enough", "usual", "kind", "try", "trying", "keep", "take", "give", "show", "put", "use", "used",
        "mean", "means",
    ]
    static let spanishConversation: Set = [
        "es", "esta", "estan", "estoy", "estamos", "son", "soy", "voy", "vas", "va", "vamos", "ir", "hola", "oye", "te",
        "le", "les", "se", "ya", "si", "como", "cuando", "donde", "casa", "tienda", "super", "supermercado", "mercado",
        "nada", "todo", "cosas", "cosa", "rato", "bueno", "buenos", "buenas", "dias", "tardes", "noches", "ok", "favor",
        "eso", "esto", "ese", "esa", "quieres", "quiere", "puedo", "tarde", "temprano", "llego", "llegas", "llegar",
        "salgo", "sales", "lista", "mandado", "hacer", "hice",
    ]

    /// Things people also "get" and "pick up".
    static let errands: Set = [
        "gas", "kid", "kids", "boys", "girls", "mom", "dad", "grandma", "grandpa", "dog", "cat", "mail", "package",
        "packages", "car", "bus", "train", "uber", "taxi", "cleaning", "laundry", "sleep", "rest", "bed", "haircut", "cash",
        "atm", "bank", "ticket", "tickets", "job", "ride", "dressed", "together", "married", "lost", "well", "better",
        "practice", "school", "daycare", "doctor", "appointment", "phone", "keys", "key", "charger", "homework", "advice",
        "break", "minute", "chance", "bathroom", "shower", "favor", "costco", "walmart", "target", "aldi", "kroger",
        "safeway", "publix", "heb", "sams", "cvs", "walgreens", "amazon", "takeout", "dinner", "lunch", "breakfast",
        "brunch", "dessert", "food", "size", "brand", "pack", "bag", "box", "bags", "movie", "game", "party", "ninos",
        "ninas", "nino", "nina", "mama", "abuela", "gasolina", "dinero", "cita", "escuela", "comida", "cena", "desayuno",
        "almuerzo", "llaves",
    ]

    /// Any of these means the message is at least partly in Spanish.
    static let spanishOnly: Set = [
        "compra", "compras", "comprar", "comprame", "trae", "traes", "traer", "traeme", "traenos", "necesito",
        "necesitamos", "ocupamos", "ocupo", "falta", "faltan", "acabo", "acabaron", "quiero", "queremos", "tenemos",
        "olvides", "encargo", "hola", "oye", "gracias", "tambien", "porfa", "porfis", "porfavor", "favor", "puedes",
        "podrias", "leche", "huevos", "queso", "pollo", "tomates", "cebolla", "cebollas", "aguacates", "azucar", "arroz",
        "frijoles", "carne", "jamon", "cerveza", "agua", "jabon", "manzanas", "platanos", "limones", "fruta", "verduras",
        "mantequilla", "jitomates", "aceite", "docena", "litro", "litros",
    ]
    /// One of these could be English or a brand, but two couldn't.
    static let spanishHints: Set = [
        "y", "de", "del", "por", "para", "hay", "unos", "unas", "una", "un", "el", "la", "los", "las", "se", "ya", "super",
        "tienda", "casa", "papel", "ajo", "cafe", "papas", "pan", "sal", "dos", "tres", "kilo", "kilos",
    ]

    /// Things that are listed on their own far more often than they describe the next word.
    static let staples: Set = ["milk", "bread", "leche", "pan"]
    /// What a brand or staple can describe: "Doritos chips", "bread crumbs". Stems, as in `Groceries.stem`.
    static let describedByNameBefore: Set = [
        "chip", "cooky", "cereal", "cracker", "cup", "bar", "candy", "chocolate", "soup", "sauce", "salad", "flour", "roll", "crumb",
        "pudding", "mix", "wipe", "diaper", "detergent", "pod",
    ]

    static let petNames: Set = ["honey", "sugar", "pumpkin", "muffin", "cupcake", "peanut", "cookie"]
}
