/**
 * Given names, to read the order of a name written in one field (the Salzburg dentists' list
 * writes most names surname first, some given name first). Every first name, split at hyphens and
 * lowercased, of the doctors' lists that give first names in their own field (Styria, Salzburg)
 * and the first word of Vienna's first names, as the three lists stood on 1 December 2026
 * (1905 names), and six given names of the dentists' list itself that none of those lists has, read
 * by hand on 1 December 2026 (`DENTISTS_ONLY`). A name missing here reads as the list's own order,
 * surname first; so does a name whose first and last words are both given names ("Laszlo
 * Heinrich").
 */
const DENTISTS_ONLY = ["claudine", "hadi", "madina", "musa", "niki", "nikolina"];

export const AT_GIVEN_NAMES: ReadonlySet<string> = new Set([
	...`
aaron abanoub abbas abd abdo abdul abdulhanan abraham achim adalbert adam adel adeleh
adelheid adil adnan adolf adrian adriena adrienne afrodite afrus afschin afshin aglaia
aglaja agnes agnieszka ahamed ahank ahmad ahmed ahmet aida aiga aigul aimee ajnacska akos
alaa albert alberto albin albrecht alejandra aleksandar aleksandra alena alestar alevtina
alex alexandar alexander alexandra alexandru alexej alexey alexis alf alfons alfred ali alia
alica alice alina alireza alja alla allessandra alma almin almira almut alois aloisia alon
alonso alvaro amal amanda ambros amelie amin amina amir amita ammar amrei amritpal an ana
anabel anahid anahit anahita anastasia anastasios anatol anca andrä andras andre andrea
andreas andrej andreja anelia angel angela angelica angelika angelina ania aniela anita anja
anke anna annahita anne anneliese annemarie annette annika anosheh anouk ansgar anthi antje
anton antonia antonio antoniu antonius anwar anze ara aram aran arash arastoo aregnaz arian
ariane ariel arif arik arkadiusz armando armin arne arnim arno arnold arnulf arschang arsine
arthur artur arwa asghar asha ashkan askold aslihan asmaa assunta astrid atef atena
athanasius atossa atousa atrin attila august aurel aurelia avdo awini axel ayad aygül ayman
aynur aysar azad azadeh azat azita babak babette bachrom baden badereddin badrea bahar
bahram balazs balint bamdad barbara bärbel bärbl barthel bartholomäus basim bayda beata
beate beatrice beatrix beda bedina behrokh behrooz bela bence benedict benedicta benedikt
benjamin benno berit berivan bernadett bernadette bernardino bernd berndt bernhard berrin
bert berta berthold bertram betina bettina bgdr bianca bibiana bilal biljana binnaz birgit
birgitt birgitta bita björn boban bogumila bojan bonni bor boris borna bosede boshra brian
brigitta brigitte brita bruna brunhilde bruno bujar burgi burkhard cäcilia caglayan caius
calin calipso camelia camilla camillo can canan caner carina carl carlo carlos carmen carola
carole carolin carolina caroline caspar cassandra catelijne catharina catharine catherine
cathrin celal celina cem cemil cesar chao charles charlotte chefarzt chehreh chenfei chi
chiara chieh ching christa christian christiana christiane christin christina christine
christof christoforos christoph christophe christopher chui chukwuemeka clara claude
claudette claudia claudio claudius claus clemens clement colin colleen conrad constantin
constanze cora cordula corinna cornelia cornelius cristian cristina csaba csilla dadbeh
dafna dagmar dagmara daisy dajo dalia damandeep damir dan dana dani daniel daniela danielle
danijel danijela danyel daphne dara daria darie darius dariush dariusz daryoush david davide
davor davud dejan delia delio demir denis denise derya desiree désirée destin detlev diana
didem diego dieter dietlind dietmar dietrich dijana dikran dilek dimitre dimitri dina dino
dirk diyani djalile doina dolores domagoj domenik dominik dominika dominique domna donatus
dong donika donja dora dóra dorian doris dorit dorota doroteja dorothea dorothee dorrit
doutora dr dragana dragoljub dragos dritan dunja duong duygu eberhard ecevit eckehard edda
edgar edina edit edita edith edmund eduard edvin edwin edyta egbert ekaterina ekkart
ekkehard ekrem elde elena eleonora eleonore elfriede elhadi elias eligiusz elina elisa
elisabeth elissa elke ella elli elma elmar elvis emad eman emanuel emel emese emil emile
emilia emiliana emilie emily emina emine emma emmerich enayat ender engelbert enikö enrico
enzo erasmia erdal erdem eren erfried ergin erhard eric erich erik erika ernest ernst erol
ersan ervin erwin eslam esma esmir esra esther eszter etelka eugen eugenia eustach eva
evamaria evelin eveline evelyn evelyne evgenia evghenia evi evica ewa ewald ewelina eyad
eyüp fabian fabienne fabio fadi fadime fahima fahmy fairoz faisal faissal falko farangiz
farhad fariba farida faris farnaz farnusch farnush farrokh farshad farshid farzad fatema
fatemeh fatih fatma faye fehima felicia felicitas felipe felix felizitas feng fercan
ferdinand fernas fidelia fidelius filiz fiona firass firozeh fisnik florence florentia
florentina florentine florian floriana floyd forouzan franca francesca francois frank
franklin frans franz franziska frederic freya frieder friederike friedrich fritz fruzsina
fuad fuat gabor gabriel gabriela gabriele gabriella gabrielle galal gebhard gebtraud georg
george georgi georgiana georgios gerald geraldine gerard gerd gerda gerfried gerhard gerhild
gerit gerlinde gernot gero gerold gerolf gerrit gersina gert gertraud gertrud gertrude
gerwig gerwin ghada ghassan gheorghe ghias gihan gilbert gilyana giorgio giovanni gisela
giselheid giulia gloria gohar golnaz golo goran gordana gordon gottfried gotthard gozime
grace gregor gregory greisa greta gudrun guido gülay gülhan gulistan günal gunda gundobert
gundolf gundula gunhild gunnar günter gunther günther guntmar gürkan gustav gusztav györgy
gyula habil hadas hadeel hadice hagen hai haitham hakan haki halid hamed hamid hamiddullah
han hana hanaa hanady hanan handan hanka hanna hannaleena hannelore hannes hanno hanns hans
hansjörg harald harriet harsono hartmut hartmuth hartwig harun hasan hassan hatem havva
hayan hazim hediye hedwig heide heidelinde heidemarie heidi heidrun heike heiko heila heimo
heinrich heinz heldemar helena helene helfried helga helge helka hella hellmuth hellvig
helmar helmi helmut helmuth hemanta hemma hendrik henrieta henriette henrik henrike henrique
herbert heribert hermann hermina hermine hersh herta herve herwig hien hieronymus hilda
hilde hildebert hildegard hildegunde ho holger hong horant horst hossein houchang houman
hubert hubertus huda hüdayi hue hugo humann huner ianko ibrahim ichiro ida ieva iga igor
ikenna ilana ildiko ilias ilona ilse ilyas iman imela immanuel imme imre ina inamaria indra
ines inga inge ingeborg inger ingmar ingo ingolf ingrid ioan ioana ioannis iran iren irena
irene irina iris irma irmfried irmgard irmtraud iryna isabel isabell isabella isabelle
ismail ismar isolde istvan iulica iuliia ivan ivana ivica ivo izak jacek jacob jacqueline
jacquelyn jael jafar jakob jaleh jamal jamala jan jana janina jannik janos jarjoura jarmila
jaroslava jasamin jasmin jasmine jasminka jeanette jeannette jefim jelena jenifer jennifer
jenny jens jerome jiangtian jimmy jinhi jinus jitka joachim joakim joanna jochen joela
johann johanna johannes john jolanta jomard jörg jörn jose josef joseph josepha josipa joze
jozsef ju juan juanita judit judith julia julian juliane julie julio julius juraj jürgen
jurij justus justyna jutta kaan kadir kadriye kai kaija kalliope kambiz kamel kamran kamyar
kanita karam karim karin karina karine karl karla karmela karmen karola karolina karoline
karoly katarina katarzyna katauon katayoun katerina katharina katherina kathrin katina katja
katrin katy kawe kay kazem ke kenneth kerstin kevin keziban khaled khalil khatereh khrystyna
kilian kimon kinga kira kirsten klara klaudia klaus klemens knut konrad konstantia
konstantin konstantina konstantinos kora korab kordula kornelia kourosch kourosh krista
krister kristian kristin kristina kristine kristof kristoffer krisztina ksenia ksenija kuno
kurosch kurosh kurt kveta kyomars kyra kyrill labib laila lamiss lara larisa larissa laszlo
laura laurenz lawrence lea leila lejla lena lenka leo leon leonard leonhard leonie leonore
leopold lesanka leyla leyly liane liang lida lidwina lie liesbeth ligia liisa lilian liliana
liliane lilit lilla lilly lin lina linda lindsay ling lioussia liping lisa lisbeth liselotte
liudmila livia ljiljana ljubomir loay lona lora lore lorenz lothar louise lu luana luay luca
lucas luci lucia lucian lucie lucija ludmila ludwig luis luise luka lukas lulit lutz luzia
lydia lyudmyla madeleine madona magda magdalena maged magnus maha mahdi maher mahfud mahir
mahitab mahmood mahmoud mahnaz mahshid mahtab mai maia maic maike maja makbule maksida
malgorzata malvina manal mandana manfred manijeh manon manoutschehr mans manuel manuela
manutschehr mara marc marcel marcela marcin marco marcus marek maren marga margareta
margarete margaretha margarita marge margherita margit margot margret margrit marguerite
maria marian mariana marianne marie mariela mariella marieluise marieta marietheres marietta
marija marijan marijeta marin marina mario marion marios marius marjan marjaneh mark marko
markus marlen marlene marlies marta martha martin martina martini martinus marton marvis
maryam maryan maryana marylin maryna marzena mathias matthäus matthias mattias maurice
mauricio max maxim maximilian may maya maylinn maysaa mazen med medic medine mefail mehdi
mehmet mehran mehraz mehrdad mehrnusch mehrshad mei meinhard meinrad melanie melek melina
melisa melitta meral merisa mesut mia micha michael michaela michal michel michele michelle
miena mihaela mihriban mika miki miklos mikulas mila milan milda milena milos mina ming minh
minoo miodrag mir miran miranda mircea mireille mirella miriam mirjam mirjana mirko miroslav
miroslaw mischa mitra mo modar mohamed mohammad mojgan momo momtaz mona monica monika morad
morela moritz mouhamad moustafa mualla mudr mufid muhammad muharem muhsen münevver murat
mustafa mykola myriam nabi nada nadejda nader nadia nadine nadja naghme naghmeh naima najah
najib namika nancy nargess naser nashat nasim natalia natalie nataliya natalja natasa
natascha nathalie navid navide nazem nazmi nebojsa neda nedjeljka negar nehad nejc nenad
neshat neslihan nestor nevena nevenka nevzat nezir nicholas niclas nico nicola nicolai
nicolas nicolaus nicole nihad nihat nika nike niklas nikola nikolai nikolaos nikolas
nikolaus nikolay niksa niloofar nilouparak nima nina nino ninon nisrin niuscha njegos noemi
nora norbert noushin nura nursan obsta ognjen ojuntschimeg olaf oleg oleh olena olga oliver
olivera olivia olivier oluwatosin omar omer or orang orbel ornella orsolya ortrud osama
oskar oswald oswin othmar otmar otto owen özkan pablo pamela panajotis paolo parham parissa
pascal paschoal patrice patricia patrick patrik patrizia patrycja paul paulina pauline
paulus pave pavel pavol pawel pedram peggy pejman peri peter petja petko petra petrivna
petros philip philipp philippe phillip phuong pia piero pierre pina piotr piroska pius
plamen polina präsident primoz priska puja qerim rabea rachel radek radu rafael rafaella
raffael raffaele rafic ragwin rahman rahnaj raimund rainald rainer raisa ralf ralph
ramazanali rami ramin ramiro ramon ramona ramtin ramzi raoul raphael rasha rasiah rawand
raymond rebecca rebekka reem regina regine reinald reiner reinfried reingard reinhard
reinhart reinhold reinold remy renata renate renato rene rené renee reyhaneh reza ricardo
richard rickard rie rita robab robert roberto robin roderich rodrig rodrigo roela rohullah
rok roland rolf roman romana romeo romina ronald rosa rosanna rose rosita rosmarie rossella
roswitha roswitta roxana roya roza rozalia rozemari rüdiger rudolf rula runa rupert ruth
ruxandra saba sabin sabina sabine sabrina saeid safak sahand said saied salih saloumeh samad
samantha samar sami samir samira sandra sandro sandy sanela sanil sanja sara sarah sarwenaz
sasa sasan sascha saskia sassan savo schahrzad schian schila schiva sebahat sebastian sedin
seham selcuk selin selina selma selman sema semih semira senad senta sepideh seraphine
sergej sergey sergio sevag severin sevgi sevinc seyed seyyed shadi shady shahbaz shahla
shahriar shahrokh shahrouz shahzada shakiba shamsalddin shapour sharif sheila shekeba
sherwin shifan shird shirin shokoufa sholeh shwu si siamak sibille sibylla sibylle siddika
siegfried sieglinde signe sigrid sigrun sigurd silke silvia simko simon simone sindhu sirkka
siroos sissi sladjan slavomira slobodanka sofia sofiia soheil soheila sohre solange soleiman
song sonia sonja sophia sophie sopie soraya sorin souhail spiro spyridon stanislaus
stanislav stanislava stefan stefanie stefano stefanos steffen stella stephan stephane
stephanie steven stjepan su sugar sun suren sürmeli susan susann susanna susanne susheel
susi suso suzanne sven svenja sviatlana sybilla sybille sylvia sylvie szabolcs szandra
szilvia tadeusz taissia talal talin tamara tamas tamme tammer tanaz tanja tarek tarkan
tasnim tatiana tatjana tatyana temur teodor teresa tereza terezia thalia thanh thea theodor
theodora theres theresa therese theresia thiemo thien thomas thorben thorsten thressia tibor
till tilman tilo timon tina tobias todor tom tomas tomislav tonatiuh toni torbjörn torsten
traian tram traugott tu tudor tuhba tülay tünde turgay türkan udo ulana uldis ülkü ulla
ulrich ulrike ümit urban uros ursula usso uta ute uwe uzma vaclav valentin valentina valeria
valerie valeriu valeska vanessa vasilica vedat veerle veit veith velislava velizar vera
verdana verena veronica veronika vesna victor victoria vijay viktor viktoria vilma vinay
vincent vineet vinod vira vit vizepräsident vjara vladislav vlado vlasios volker vulnet wafa
wafaa walid wallie walpurga walter walther waltraud waltraut wanda warumporn wen weniamin
wenzel werner wernfried wiebke wieland wilfried wilhelm willi willibald wilma wiltrud
winfried wolf wolfgang wolfram xaver xenia xhevair xhevdet yali yan yana yanbo yas yasmin
yelena yen ying yong yongli yörük you yüksel yuliia yves yvetta yvonne zacaria zahra zdenka
zdravko zeliha zeljka zeljko zhaohui zinaida zinatossadat zoltan zorica zrinka zsofia zsuzsa
zsuzsanna zuzana zweti zwi
`
		.trim()
		.split(/\s+/),
	...DENTISTS_ONLY,
]);
