/**
 * ============================================================================
 * CAHIER DES CHARGES — PRINCIPES DIRECTEURS DU PARENT (a relire regulierement)
 * ============================================================================
 * Ce memo resume les exigences donnees au fil du developpement. Toute
 * modification des jeux, du contenu ou du moteur d'adaptation doit rester
 * fidele a ces principes. A relire avant d'ajouter un jeu ou du contenu.
 *
 * 1) NIVEAU PEDAGOGIQUE — s'inspirer des 5 meilleurs systemes educatifs
 *    du monde (classements PIRLS / TIMSS) :
 *    - Maths : methode de Singapour (approche concret -> image -> abstrait,
 *      modele en barres, "faire 10", operations reciproques mult/div).
 *    - Lecture : science de la lecture / conscience phonologique
 *      (segmenter, fusionner, manipuler les sons), puis fluence et
 *      comprehension a partir du CE1.
 *    - Le contenu doit couvrir TOUTE la scolarite, sans s'arreter au
 *      niveau scolaire reel de l'enfant : MS, GS, CP, CE1, CE2, CM1, CM2,
 *      6e et au-dela si besoin. Un enfant qui reussit tres bien ne doit
 *      jamais etre plafonne artificiellement par son niveau de classe.
 *
 * 2) PROGRESSION / ADAPTATION — doit etre rapide, juste, et honnete :
 *    - Une seule echelle continue (niveau scolaire + palier fusionnes en
 *      "crans"), pour pouvoir depasser librement le niveau assigne.
 *    - La difficulte doit s'adapter TRES vite au niveau reel de l'enfant :
 *      une reussite parfaite fait monter de plus en plus de crans d'affilee
 *      (acceleration +1, +2, +3...), pour trouver le point de rupture en
 *      quelques sessions (pas des dizaines).
 *    - Le temps de reponse compte autant que la justesse : une bonne
 *      reponse mais tres lente ne doit PAS etre traitee comme une vraie
 *      maitrise (voir temps_reference_secondes dans la table progression).
 *    - Ne JAMAIS interrompre un enfant en plein milieu d'une manche ou
 *      d'une session, que ce soit pour la jauge de temps ou pour un
 *      changement de niveau. Toute limite (temps de jeu, etc.) ne
 *      s'applique qu'aux moments de transition (retour a la carte).
 *
 * 3) REPETITIVITE — a combattre en permanence :
 *    - Le contenu (mots, sons, animaux, objets, images) doit etre riche
 *      et varie : eviter de montrer toujours les memes elements. Grossir
 *      regulierement les pools de contenu, surtout les plus petits.
 *    - Dans une meme session, ne jamais repeter un element deja vu tant
 *      que le stock disponible n'est pas epuise.
 *    - Diversifier les MECANIQUES de jeu, pas seulement le contenu :
 *      "choisis la bonne reponse parmi 3" ne doit pas etre l'unique
 *      interaction de l'app. Chercher activement des mecaniques
 *      differentes (memory, sequences a repeter, tri, puzzle, frise
 *      chronologique, repares spatial, etc.) pour que jouer ne devienne
 *      jamais lassant ou "reducteur".
 *
 * 4) VOIX — a utiliser avec parcimonie :
 *    - Lecture automatique UNIQUEMENT quand c'est indispensable pour
 *      comprendre la consigne (aucune image disponible, texte a lire).
 *    - Partout ailleurs, la voix reste disponible sur simple demande
 *      (bouton micro), jamais imposee a chaque manche.
 * ============================================================================
 */

import 'react-native-url-polyfill/auto';
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState, createContext } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  FlatList,
  Modal,
  ScrollView,
  Animated,
  Easing,
  Alert,
  Image,
  useWindowDimensions,
  AppState,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import * as Speech from 'expo-speech';
import * as LocalAuthentication from 'expo-local-authentication';
import * as ImagePicker from 'expo-image-picker';
import { Audio } from 'expo-av';
import * as ScreenOrientation from 'expo-screen-orientation';
import * as DocumentPicker from 'expo-document-picker';
import { Accelerometer } from 'expo-sensors';

const CAMPAGNE_MAP_IMAGE = require('../assets/carte-campagne.jpg');
const CAMPAGNE_MAP_ASPECT = 760 / 1690;

// A mettre a jour a chaque envoi de code, pour verifier depuis l'app
// quelle version est vraiment installee sur le telephone.
const APP_BUILD_VERSION = '30/07/2026 - 14 correctifs : bouton P, ecran theme compact, surbrillance apres 3 erreurs, micro repositionne, anti-repetition renforce, texte adaptatif Monde Capitales, Memoire Etoiles sans erreurs, taille uniforme, Pommes de Luma gauche-droite, Cachettes de Luma 4 directions et avatars varies';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

// ============================================================
// Connexion Supabase
// ============================================================
const SUPABASE_URL = 'https://ljswlkrhsufxbmxwwsol.supabase.co';
const SUPABASE_KEY = 'sb_publishable_IlVBCZOtS3Qa2wMVa6Eu7Q_lNBiE7ps';

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// ============================================================
// Journal des plantages - retour de Thierry : les plantages
// n'apparaissent que dans une notification Android qui disparait
// au toucher, impossible a capturer. Chaque erreur est donc
// enregistree automatiquement (table journal_erreurs) : d'abord en
// local (AsyncStorage, survit a la fermeture de l'appli), puis
// envoyee a Supabase - au moment de l'erreur si possible, sinon au
// prochain demarrage. client_id evite les doublons.
// ============================================================
const contexteErreur = { ecran: null, profilId: null, prenom: null };
let nbErreursCetteSession = 0;
let updateIdCourant = null;
try {
  // eslint-disable-next-line global-require
  updateIdCourant = require('expo-updates').updateId ?? null;
} catch (e) {
  updateIdCourant = null;
}

const PREFIXE_CLE_ERREUR = 'journal_erreur_';

// Envoie les erreurs sauvegardees localement (appelee au demarrage
// suivant, jamais pendant un plantage : le reseau est trop lent/pas
// fiable a ce moment-la pour qu'on puisse compter dessus).
async function envoyerErreursEnAttente() {
  try {
    const toutesLesCles = await AsyncStorage.getAllKeys();
    const cles = toutesLesCles.filter((k) => k.startsWith(PREFIXE_CLE_ERREUR));
    if (cles.length === 0) return;
    const paires = await AsyncStorage.multiGet(cles);
    const entrees = paires.map(([, v]) => { try { return JSON.parse(v); } catch (e) { return null; } }).filter(Boolean);
    if (entrees.length === 0) { await AsyncStorage.multiRemove(cles); return; }
    const { error } = await supabase
      .from('journal_erreurs')
      .upsert(entrees, { onConflict: 'client_id', ignoreDuplicates: true });
    if (!error) await AsyncStorage.multiRemove(cles);
  } catch (e) {
    // On reessaiera au prochain demarrage.
  }
}

// Sauvegarde LOCALE seule, un seul appel (cle unique, pas de lecture
// prealable) pour maximiser les chances d'aboutir avant qu'Android ne
// termine le processus suite a un plantage fatal. L'envoi reseau se
// fait uniquement plus tard, au demarrage suivant (envoyerErreursEnAttente).
async function enregistrerErreur(erreur, type, pileComposants) {
  try {
    nbErreursCetteSession += 1;
    if (nbErreursCetteSession > 25) return; // garde-fou contre une boucle d'erreurs
    const entree = {
      client_id: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      survenu_le: new Date().toISOString(),
      type,
      message: String(erreur?.message ?? erreur ?? 'inconnu').slice(0, 2000),
      pile: String(erreur?.stack ?? '').slice(0, 6000),
      pile_composants: pileComposants ? String(pileComposants).slice(0, 4000) : null,
      ecran: contexteErreur.ecran,
      profil_id: contexteErreur.profilId,
      prenom: contexteErreur.prenom,
      update_id: updateIdCourant,
      plateforme: `${Platform.OS} ${Platform.Version}`,
    };
    await AsyncStorage.setItem(PREFIXE_CLE_ERREUR + entree.client_id, JSON.stringify(entree));
  } catch (e) {
    // L'enregistreur ne doit jamais provoquer lui-meme un plantage.
  }
}

// Plantages JavaScript non rattrapes (ceux qui ferment l'appli) : on
// laisse un court instant pour ecrire localement (un seul appel, tres
// rapide) avant de laisser Android fermer l'appli comme avant.
if (global.ErrorUtils && !global.__journalErreursInstalle) {
  global.__journalErreursInstalle = true;
  const gestionnaireParDefaut = global.ErrorUtils.getGlobalHandler();
  global.ErrorUtils.setGlobalHandler((erreur, estFatale) => {
    const delai = new Promise((resolve) => setTimeout(resolve, 1500));
    Promise.race([enregistrerErreur(erreur, estFatale ? 'fatale' : 'non_fatale'), delai])
      .finally(() => gestionnaireParDefaut(erreur, estFatale));
  });
}

// Promesses rejetees sans .catch() : ne ferment pas l'appli, mais
// peuvent expliquer un comportement bizarre - enregistrees aussi.
if (global.HermesInternal?.enablePromiseRejectionTracker) {
  try {
    global.HermesInternal.enablePromiseRejectionTracker({
      allRejections: true,
      onUnhandled: (_id, erreur) => { enregistrerErreur(erreur, 'promesse'); },
      onHandled: () => {},
    });
  } catch (e) {
    // Non bloquant.
  }
}

// Detection des plantages NATIFS (hors JavaScript) : un plantage natif
// ne passe jamais par global.ErrorUtils, invisible pour l'enregistreur
// ci-dessus. On laisse donc un petit repere en memoire a chaque prise
// de premier plan ("actif"), efface proprement en passant en arriere-
// plan ("en_pause"). Si au demarrage suivant le repere dit encore
// "actif" pour l'ecran ou l'enfant etait, l'appli n'est jamais passee
// en arriere-plan avant de disparaitre : signe d'une fermeture
// anormale (plantage, y compris natif), meme sans savoir pourquoi.
const CLE_REPERE_SESSION = 'repere_session_active';

async function verifierFermetureAnormalePrecedente() {
  try {
    const brut = await AsyncStorage.getItem(CLE_REPERE_SESSION);
    if (!brut) return;
    const repere = JSON.parse(brut);
    if (repere?.etat === 'actif') {
      await enregistrerErreur(
        { message: 'Fermeture anormale detectee (repere jamais passe en arriere-plan)' },
        'fermeture_anormale_possible',
        null
      );
      contexteErreur.ecran = repere.ecran ?? null;
      contexteErreur.profilId = repere.profilId ?? null;
      contexteErreur.prenom = repere.prenom ?? null;
    }
  } catch (e) {
    // Non bloquant.
  }
}

function marquerRepereSession(etat) {
  AsyncStorage.setItem(CLE_REPERE_SESSION, JSON.stringify({
    etat,
    ecran: contexteErreur.ecran,
    profilId: contexteErreur.profilId,
    prenom: contexteErreur.prenom,
    le: new Date().toISOString(),
  })).catch(() => {});
}

AppState.addEventListener('change', (etat) => {
  marquerRepereSession(etat === 'active' ? 'actif' : 'en_pause');
});

// Erreurs d'affichage d'un ecran : au lieu de fermer l'appli, on
// affiche un ecran de secours qui ramene au debut, et on enregistre.
class GardienErreurs extends React.Component {
  constructor(props) {
    super(props);
    this.state = { erreur: null, cle: 0 };
  }

  static getDerivedStateFromError(erreur) {
    return { erreur };
  }

  componentDidCatch(erreur, info) {
    enregistrerErreur(erreur, 'affichage', info?.componentStack);
  }

  render() {
    if (this.state.erreur) {
      return (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: '#FFF8E7' }}>
          <Text style={{ fontSize: 48 }}>🌳</Text>
          <Text style={{ fontSize: 20, fontWeight: '800', color: '#2F4A2A', textAlign: 'center', marginTop: 12 }}>
            Oups, un petit souci dans la forêt !
          </Text>
          <Pressable
            onPress={() => this.setState((s) => ({ erreur: null, cle: s.cle + 1 }))}
            style={{ marginTop: 24, backgroundColor: '#F4A62A', borderRadius: 18, paddingVertical: 14, paddingHorizontal: 28 }}
          >
            <Text style={{ fontSize: 18, fontWeight: '800', color: '#2F4A2A' }}>On repart !</Text>
          </Pressable>
        </View>
      );
    }
    return <React.Fragment key={this.state.cle}>{this.props.children}</React.Fragment>;
  }
}

// Ecran et profil en cours, joints a chaque erreur enregistree.
function mettreAJourContexteErreur(etatNavigation) {
  try {
    let route = etatNavigation?.routes?.[etatNavigation.index ?? 0];
    while (route?.state?.routes) route = route.state.routes[route.state.index ?? 0];
    contexteErreur.ecran = route?.name ?? null;
    const profil = route?.params?.profil;
    if (profil) {
      contexteErreur.profilId = profil.id ?? null;
      contexteErreur.prenom = profil.prenom ?? null;
    }
    marquerRepereSession('actif');
  } catch (e) {
    // Non bloquant.
  }
}

// ============================================================
// Thème
// ============================================================
const colors = {
  cream: '#FFF8E7',
  mossDeep: '#2F4A2C',
  mossSoft: '#7FA36B',
  sand: '#FFE1A8',
  ink: '#3A3226',
  gold: '#F5A623',
  blue: '#1E96D6',
  success: '#3FAE6B',
  error: '#E85D5D',
};

// Petite variété de couleurs pour les pierres, pour que ce soit plus vivant
// qu'une seule teinte uniforme.
const STONE_COLORS = ['#FFE1A8', '#B8E0D2', '#FFD3D3', '#D4E4FF', '#FCE8B4'];

// Couleurs vives pour l'univers (bannières, bulles de dialogue)
const VIVID = {
  orange: '#FF8A3D',
  orangeDark: '#E8792B',
  sky: '#4FC3E8',
  yellow: '#FFC93D',
  pink: '#FF7EB3',
  cream: '#FFF6EA',
};

// ============================================================
// Personnages de La Forêt des Murmures — construits avec des formes
// (pas d'illustrations disponibles, donc du "flat design" en Views)
// ============================================================
// ============================================================
// Icone moderne (pomme dessinee) pour remplacer l'emoji systeme,
// plus net et coherent que l'emoji classique.
// ============================================================
// ============================================================
// Photo de profil et memos vocaux — utilitaires partages
// (upload vers Supabase Storage, choix galerie/appareil photo,
// enregistrement audio).
// ============================================================
async function uploadFileToStorage(bucket, path, uri, contentType) {
  try {
    const response = await fetch(uri);
    // Sur Android, passer un Blob directement a Supabase est connu pour
    // echouer silencieusement ou produire un fichier vide (bug documente
    // d'Expo) - un ArrayBuffer est beaucoup plus fiable.
    const arraybuffer = await response.arrayBuffer();
    const { error } = await supabase.storage.from(bucket).upload(path, arraybuffer, {
      contentType,
      upsert: true,
    });
    if (error) {
      console.warn('Erreur upload', error);
      return { url: null, error: error.message ?? String(error) };
    }
    const { data } = supabase.storage.from(bucket).getPublicUrl(path);
    return { url: data?.publicUrl ?? null, error: null };
  } catch (e) {
    console.warn('Erreur upload', e);
    return { url: null, error: e?.message ?? String(e) };
  }
}

async function pickImageFromLibrary() {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return null;
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ImagePicker.MediaTypeOptions.Images,
    allowsEditing: true,
    aspect: [1, 1],
    quality: 0.6,
  });
  if (result.canceled) return null;
  return result.assets[0].uri;
}

async function pickImageFromCamera() {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) return null;
  const result = await ImagePicker.launchCameraAsync({
    allowsEditing: true,
    aspect: [1, 1],
    quality: 0.6,
  });
  if (result.canceled) return null;
  return result.assets[0].uri;
}

// Ouvre le choix galerie / appareil photo, renvoie l'uri locale choisie (ou null).
// Renvoie soit une uri de photo locale, soit le mot-cle special
// '__AVATAR__' (l'appelant doit alors laisser choisir un avatar du jeu),
// soit null si annule.
function choosePhotoSource() {
  return new Promise((resolve) => {
    Alert.alert(
      'Photo de profil',
      'Choisir la photo',
      [
        { text: '🖼️ Galerie', onPress: async () => resolve(await pickImageFromLibrary()) },
        { text: '📷 Appareil photo', onPress: async () => resolve(await pickImageFromCamera()) },
        { text: '🎭 Avatar du jeu', onPress: () => resolve('__AVATAR__') },
        { text: 'Annuler', style: 'cancel', onPress: () => resolve(null) },
      ],
      { cancelable: true, onDismiss: () => resolve(null) }
    );
  });
}

// ============================================================
// Memos vocaux — enregistrement par le parent, lecture aleatoire
// pendant les jeux (jamais automatique a chaque manche).
// ============================================================
async function fetchMemosConfig(familleId) {
  if (!familleId) return { frequence: null, memos: {} };
  const [{ data: params }, { data: memosData }] = await Promise.all([
    supabase.from('parametres_parentaux').select('frequence_memos').eq('famille_id', familleId).maybeSingle(),
    supabase.from('memos_vocaux').select('categorie, audio_url').eq('famille_id', familleId),
  ]);
  const memos = { bonne_reponse: [], mauvaise_reponse: [], encouragement_fin: [] };
  (memosData ?? []).forEach((m) => {
    if (memos[m.categorie]) memos[m.categorie].push(m.audio_url);
  });
  return { frequence: params?.frequence_memos ?? null, memos };
}

// Joue un memo au hasard pour la categorie donnee, avec une probabilite de
// 1/frequence (donc en moyenne une fois toutes les "frequence" reponses,
// jamais systematiquement). Ne bloque jamais le jeu si ca echoue.
let dernierMemoJoueA = 0; // horodatage du dernier memo vocal joue, tous jeux confondus

// Son des jeux : coupe par l'enfant (icone haut-parleur), remis a zero quand on
// change de jeu. lastSpokenText = derniere phrase dite, pour l'icone "repeter".
let gameVoiceMuted = false;
let lastSpokenText = '';

async function maybePlayMemo(memosConfig, categorie) {
  if (gameVoiceMuted) return;
  if (!memosConfig || !memosConfig.frequence) return;
  const pool = memosConfig.memos?.[categorie] ?? [];
  if (pool.length === 0) return;
  if (Math.random() >= 1 / memosConfig.frequence) return;
  // Empeche plusieurs memos de se lancer en rafale (ex: Boule qui Roule
  // peut declencher ceci a chaque objet attrape, potentiellement
  // plusieurs fois par seconde) - retour de Thierry sur des plantages de
  // plus en plus frequents, plausiblement lies a un empilement de sons
  // audio charges en meme temps. Un memo a la fois, jamais plus rapproche
  // que 2 secondes.
  const maintenant = Date.now();
  if (maintenant - dernierMemoJoueA < 2000) return;
  dernierMemoJoueA = maintenant;
  try {
    const url = pool[Math.floor(Math.random() * pool.length)];
    const { sound } = await Audio.Sound.createAsync({ uri: url });
    let libere = false;
    const liberer = () => { if (!libere) { libere = true; sound.unloadAsync().catch(() => {}); } };
    sound.setOnPlaybackStatusUpdate((status) => {
      if (status.didJustFinish) liberer();
    });
    setTimeout(liberer, 15000); // filet de securite, meme principe que playSoundEffect
    await sound.playAsync();
  } catch (e) {
    // Non bloquant : un memo qui ne joue pas ne doit jamais casser le jeu.
  }
}

// Laisse le parent choisir un fichier audio deja existant sur son telephone
// (enregistre avec n'importe quelle appli), l'upload et cree la ligne en base.
async function pickAndAddMemo(familleId, categorie) {
  const result = await DocumentPicker.getDocumentAsync({ type: 'audio/*', copyToCacheDirectory: true });
  if (result.canceled || !result.assets?.[0]) return false;
  const file = result.assets[0];
  const ext = (file.name?.split('.').pop() || 'm4a').toLowerCase();
  const path = `${familleId}/${categorie}/${Date.now()}.${ext}`;
  const { url } = await uploadFileToStorage('memos-vocaux', path, file.uri, file.mimeType || 'audio/mpeg');
  if (!url) return false;
  await supabase.from('memos_vocaux').insert({ famille_id: familleId, categorie, audio_url: url });
  return true;
}

async function playPreview(url) {
  try {
    const { sound } = await Audio.Sound.createAsync({ uri: url });
    let libere = false;
    const liberer = () => { if (!libere) { libere = true; sound.unloadAsync().catch(() => {}); } };
    sound.setOnPlaybackStatusUpdate((status) => {
      if (status.didJustFinish) liberer();
    });
    setTimeout(liberer, 15000);
    await sound.playAsync();
  } catch (e) {
    // Non bloquant.
  }
}

function ModernApple({ size = 28, color = '#E5533D' }) {
  const s = size;
  return (
    <View style={{ width: s, height: s * 1.2 }}>
      <View
        style={{
          position: 'absolute', top: 0, left: s * 0.46, width: s * 0.09, height: s * 0.22,
          backgroundColor: '#7A5230', borderRadius: 2, transform: [{ rotate: '12deg' }],
        }}
      />
      <View
        style={{
          position: 'absolute', top: s * 0.02, left: s * 0.52, width: s * 0.3, height: s * 0.18,
          backgroundColor: '#66BB6A', borderRadius: s * 0.14, transform: [{ rotate: '-20deg' }],
        }}
      />
      <View
        style={{
          position: 'absolute', top: s * 0.2, width: s * 0.92, height: s * 0.85,
          borderRadius: s * 0.46, backgroundColor: color,
        }}
      >
        <View
          style={{
            position: 'absolute', top: s * 0.14, left: s * 0.16, width: s * 0.22, height: s * 0.3,
            borderRadius: s * 0.12, backgroundColor: 'rgba(255,255,255,0.35)',
          }}
        />
      </View>
    </View>
  );
}

function ModernAppleRow({ count, color, size = 26 }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 5 }}>
      {Array.from({ length: Math.max(0, count) }).map((_, i) => (
        <ModernApple key={i} size={size} color={color} />
      ))}
    </View>
  );
}

// Reserve d'objets a compter, variee (fruits, animaux, jouets, objets du
// quotidien) pour que ce ne soit pas toujours des pommes - tiree au hasard
// a chaque manche plutot que stockee en base, pour couvrir tout le contenu
// existant sans avoir a le retoucher.
const OBJETS_A_COMPTER = ['🍎', '🍓', '🍌', '🍇', '🍊', '⭐', '🎈', '🐝', '🐞', '🦋', '🐣', '🌸', '🍄', '🐚', '🎲', '🧩', '🚗', '🎁', '🦆', '🐟'];
function pickRandomObjet(seed) {
  // Un "seed" simple base sur les valeurs de la manche pour garder le meme
  // objet pendant toute la manche (pas de changement entre deux rendus).
  const idx = Math.abs(seed) % OBJETS_A_COMPTER.length;
  return OBJETS_A_COMPTER[idx];
}
function EmojiCountRow({ count, emoji, size = 30 }) {
  // Plus il y a d'objets a afficher, plus ils doivent etre petits pour ne
  // jamais deborder de l'ecran, meme dans un espace deja restreint (ex: les
  // deux groupes d'une comparaison cote a cote).
  const tailleAdaptee =
    count > 20 ? Math.min(size, 14) :
    count > 12 ? Math.min(size, 18) :
    count > 6 ? Math.min(size, 22) :
    size;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 4 }}>
      {Array.from({ length: Math.max(0, count) }).map((_, i) => (
        <Text key={i} style={{ fontSize: tailleAdaptee }}>{emoji}</Text>
      ))}
    </View>
  );
}

// Variante avec des objets-pieges melanges parmi ceux a compter (ex: des
// poires au milieu des pommes, qu'il ne faut PAS compter) - permet de
// varier une mecanique de comptage repetee sur plusieurs manches sans
// changer la question elle-meme. L'ordre est fige (useMemo) pour que les
// objets ne sautent pas de place a chaque re-rendu pendant que l'enfant
// compte.
function EmojiCountRowMixed({ count, emoji, distracteurCount, distracteurEmoji, size = 30 }) {
  const items = useMemo(() => {
    const arr = [
      ...Array.from({ length: Math.max(0, count) }, () => emoji),
      ...Array.from({ length: Math.max(0, distracteurCount ?? 0) }, () => distracteurEmoji),
    ];
    return shuffle(arr);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count, emoji, distracteurCount, distracteurEmoji]);
  const total = items.length;
  const tailleAdaptee =
    total > 20 ? Math.min(size, 14) :
    total > 12 ? Math.min(size, 18) :
    total > 6 ? Math.min(size, 22) :
    size;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 4 }}>
      {items.map((e, i) => (
        <Text key={i} style={{ fontSize: tailleAdaptee }}>{e}</Text>
      ))}
    </View>
  );
}

function Critter({ size = 90, bodyColor, faceColor, earType = 'triangle', earColor, showBeak, beakColor }) {
  const s = size;
  const earPiece = (side) => {
    if (earType === 'round') {
      return (
        <View
          style={{
            position: 'absolute', top: -s * 0.06, [side]: s * 0.02,
            width: s * 0.26, height: s * 0.3, borderRadius: s * 0.15, backgroundColor: earColor,
          }}
        />
      );
    }
    if (earType === 'long') {
      return (
        <View
          style={{
            position: 'absolute', top: -s * 0.34, [side]: s * 0.14,
            width: s * 0.15, height: s * 0.42, borderRadius: s * 0.08, backgroundColor: earColor,
          }}
        />
      );
    }
    return (
      <View
        style={{
          position: 'absolute', top: -s * 0.02, [side]: s * 0.06, width: 0, height: 0,
          borderLeftWidth: s * 0.14, borderRightWidth: s * 0.14, borderBottomWidth: s * 0.24,
          borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: earColor,
        }}
      />
    );
  };

  return (
    <View style={{ width: s, height: s * 1.15, alignItems: 'center' }}>
      <View style={{ width: s, height: s * 0.9, alignItems: 'center' }}>
        {earPiece('left')}
        {earPiece('right')}
        <View
          style={{
            width: s * 0.82, height: s * 0.74, borderRadius: s * 0.4,
            backgroundColor: bodyColor, marginTop: s * 0.16,
            alignItems: 'center', justifyContent: 'center',
          }}
        >
          <View style={{ flexDirection: 'row', gap: s * 0.14, marginBottom: s * 0.06 }}>
            <View style={{ width: s * 0.17, height: s * 0.17, borderRadius: s * 0.09, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: s * 0.07, height: s * 0.07, borderRadius: s * 0.04, backgroundColor: '#2F2A22' }} />
            </View>
            <View style={{ width: s * 0.17, height: s * 0.17, borderRadius: s * 0.09, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: s * 0.07, height: s * 0.07, borderRadius: s * 0.04, backgroundColor: '#2F2A22' }} />
            </View>
          </View>
          {showBeak ? (
            <View
              style={{
                width: 0, height: 0, borderLeftWidth: s * 0.05, borderRightWidth: s * 0.05, borderTopWidth: s * 0.07,
                borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: beakColor,
              }}
            />
          ) : (
            <View style={{ width: s * 0.34, height: s * 0.24, borderRadius: s * 0.14, backgroundColor: faceColor }} />
          )}
        </View>
      </View>
    </View>
  );
}

function Noisette({ size }) {
  return <Critter size={size} bodyColor={VIVID.orangeDark} faceColor={VIVID.cream} earType="triangle" earColor={VIVID.orangeDark} />;
}
function Maestro({ size }) {
  return <Critter size={size} bodyColor="#8B6F47" faceColor={VIVID.yellow} earType="round" earColor="#8B6F47" showBeak beakColor={VIVID.yellow} />;
}
function Luma({ size }) {
  return <Critter size={size} bodyColor="#F3E1C4" faceColor="#fff" earType="long" earColor="#F3E1C4" />;
}

function SpeechBubble({ text }) {
  return (
    <View style={styles.speechBubble}>
      <Text style={styles.speechBubbleText}>{text}</Text>
      <View style={styles.speechBubbleTail} />
    </View>
  );
}

function mapTipFor(profil) {
  const niveau = profil.niveau_global ?? 0;
  if (niveau === 0) return "Prêt pour ta première aventure ?";
  if (niveau < 10) return "Continue comme ça, tu progresses bien !";
  if (niveau < 50) return "Noisette est fier de toi !";
  if (niveau < 200) return "Quelle belle progression dans la forêt !";
  return "Tu es un vrai champion de la forêt !";
}


function CharacterRow({ Character, size, text, bounce }) {
  return (
    <View style={styles.characterRow}>
      {bounce ? (
        <View style={{ width: size, height: size * 1.15 }}>
          <BouncingWrap size={size}><Character size={size} /></BouncingWrap>
        </View>
      ) : (
        <Character size={size} />
      )}
      {text ? <SpeechBubble text={text} /> : null}
    </View>
  );
}


// ============================================================
// Chaine d'avatar de jeu (100 echelons, un tous les 10 niveaux)
// ============================================================
const AVATAR_CHAIN = [
  { code: 'fourmi', name: 'Fourmi', emoji: '🐜' },
  { code: 'coccinelle', name: 'Coccinelle', emoji: '🐞' },
  { code: 'papillon', name: 'Papillon', emoji: '🦋' },
  { code: 'abeille', name: 'Abeille', emoji: '🐝' },
  { code: 'escargot', name: 'Escargot', emoji: '🐌' },
  { code: 'ver_luisant', name: 'Ver luisant', emoji: '🐛' },
  { code: 'sauterelle', name: 'Sauterelle', emoji: '🦗' },
  { code: 'libellule', name: 'Libellule', emoji: '🪰' },
  { code: 'scarabee', name: 'Scarabee', emoji: '🪲' },
  { code: 'grillon', name: 'Grillon', emoji: '🦗' },
  { code: 'souris', name: 'Souris', emoji: '🐭' },
  { code: 'mulot', name: 'Mulot', emoji: '🐭' },
  { code: 'musaraigne', name: 'Musaraigne', emoji: '🐁' },
  { code: 'grenouille', name: 'Grenouille', emoji: '🐸' },
  { code: 'crapaud', name: 'Crapaud', emoji: '🐸' },
  { code: 'lezard', name: 'Lezard', emoji: '🦎' },
  { code: 'tetard', name: 'Tetard', emoji: '🐸' },
  { code: 'campagnol', name: 'Campagnol', emoji: '🐹' },
  { code: 'chenille', name: 'Chenille', emoji: '🐛' },
  { code: 'criquet', name: 'Criquet', emoji: '🦗' },
  { code: 'herisson', name: 'Herisson', emoji: '🦔' },
  { code: 'taupe', name: 'Taupe', emoji: '🐹' },
  { code: 'ecureuil', name: 'Ecureuil', emoji: '🐿️' },
  { code: 'tamia', name: 'Tamia', emoji: '🐿️' },
  { code: 'chauve_souris', name: 'Chauve-souris', emoji: '🦇' },
  { code: 'belette', name: 'Belette', emoji: '🦡' },
  { code: 'furet', name: 'Furet', emoji: '🦡' },
  { code: 'putois', name: 'Putois', emoji: '🦡' },
  { code: 'rat_des_champs', name: 'Rat des champs', emoji: '🐀' },
  { code: 'loir', name: 'Loir', emoji: '🐭' },
  { code: 'geai', name: 'Geai', emoji: '🐦' },
  { code: 'pie', name: 'Pie', emoji: '🐦\u200d⬛' },
  { code: 'corbeau', name: 'Corbeau', emoji: '🐦\u200d⬛' },
  { code: 'faucon_crecerelle', name: 'Faucon crecerelle', emoji: '🦅' },
  { code: 'chouette', name: 'Chouette', emoji: '🦉' },
  { code: 'heron', name: 'Heron', emoji: '🦩' },
  { code: 'cigogne', name: 'Cigogne', emoji: '🦢' },
  { code: 'pelican', name: 'Pelican', emoji: '🐦' },
  { code: 'perruche', name: 'Perruche', emoji: '🦜' },
  { code: 'toucan', name: 'Toucan', emoji: '🦜' },
  { code: 'martre', name: 'Martre', emoji: '🦡' },
  { code: 'fouine', name: 'Fouine', emoji: '🦡' },
  { code: 'mangouste', name: 'Mangouste', emoji: '🦡' },
  { code: 'suricate', name: 'Suricate', emoji: '🦫' },
  { code: 'blaireau', name: 'Blaireau', emoji: '🦡' },
  { code: 'genette', name: 'Genette', emoji: '🐆' },
  { code: 'chacal', name: 'Chacal', emoji: '🐺' },
  { code: 'ragondin', name: 'Ragondin', emoji: '🦫' },
  { code: 'loutre', name: 'Loutre', emoji: '🦦' },
  { code: 'ocelot', name: 'Ocelot', emoji: '🐆' },
  { code: 'gazelle', name: 'Gazelle', emoji: '🦌' },
  { code: 'impala', name: 'Impala', emoji: '🦌' },
  { code: 'antilope', name: 'Antilope', emoji: '🦌' },
  { code: 'springbok', name: 'Springbok', emoji: '🦌' },
  { code: 'zebre', name: 'Zebre', emoji: '🦓' },
  { code: 'gnou', name: 'Gnou', emoji: '🐃' },
  { code: 'autruche', name: 'Autruche', emoji: '🦩' },
  { code: 'phacochere', name: 'Phacochere', emoji: '🐗' },
  { code: 'sanglier', name: 'Sanglier', emoji: '🐗' },
  { code: 'chevre_de_montagne', name: 'Chevre de montagne', emoji: '🐐' },
  { code: 'lievre', name: 'Lievre', emoji: '🐇' },
  { code: 'renard_des_neiges', name: 'Renard des neiges', emoji: '🦊' },
  { code: 'coyote', name: 'Coyote', emoji: '🐺' },
  { code: 'lynx', name: 'Lynx', emoji: '🐈' },
  { code: 'caracal', name: 'Caracal', emoji: '🐈' },
  { code: 'chat_sauvage', name: 'Chat sauvage', emoji: '🐈\u200d⬛' },
  { code: 'guepard', name: 'Guepard', emoji: '🐆' },
  { code: 'loup', name: 'Loup', emoji: '🐺' },
  { code: 'puma', name: 'Puma', emoji: '🐆' },
  { code: 'panthere', name: 'Panthere', emoji: '🐆' },
  { code: 'cerf', name: 'Cerf', emoji: '🦌' },
  { code: 'elan', name: 'Elan', emoji: '🦌' },
  { code: 'wapiti', name: 'Wapiti', emoji: '🦌' },
  { code: 'bison', name: 'Bison', emoji: '🦬' },
  { code: 'buffle_d_afrique', name: 'Buffle d\'Afrique', emoji: '🐃' },
  { code: 'hippopotame', name: 'Hippopotame', emoji: '🦛' },
  { code: 'chameau', name: 'Chameau', emoji: '🐫' },
  { code: 'yack', name: 'Yack', emoji: '🐂' },
  { code: 'girafe', name: 'Girafe', emoji: '🦒' },
  { code: 'rhinoceros_noir', name: 'Rhinoceros noir', emoji: '🦏' },
  { code: 'ours_brun', name: 'Ours brun', emoji: '🐻' },
  { code: 'ours_noir', name: 'Ours noir', emoji: '🐻' },
  { code: 'gorille', name: 'Gorille', emoji: '🦍' },
  { code: 'chimpanze', name: 'Chimpanze', emoji: '🐒' },
  { code: 'jaguar', name: 'Jaguar', emoji: '🐆' },
  { code: 'leopard', name: 'Leopard', emoji: '🐆' },
  { code: 'tigre_du_bengale', name: 'Tigre du Bengale', emoji: '🐅' },
  { code: 'crocodile_du_nil', name: 'Crocodile du Nil', emoji: '🐊' },
  { code: 'python', name: 'Python', emoji: '🐍' },
  { code: 'aigle_royal', name: 'Aigle royal', emoji: '🦅' },
  { code: 'ours_polaire', name: 'Ours polaire', emoji: '🐻\u200d❄️' },
  { code: 'rhinoceros_blanc', name: 'Rhinoceros blanc', emoji: '🦏' },
  { code: 'gorille_des_montagnes', name: 'Gorille des montagnes', emoji: '🦍' },
  { code: 'elephant_de_foret', name: 'Elephant de foret', emoji: '🐘' },
  { code: 'elephant_de_savane', name: 'Elephant de savane', emoji: '🐘' },
  { code: 'panthere_des_neiges', name: 'Panthere des neiges', emoji: '🐆' },
  { code: 'tigre_de_siberie', name: 'Tigre de Siberie', emoji: '🐅' },
  { code: 'grizzly_geant', name: 'Grizzly geant', emoji: '🐻' },
  { code: 'lionne', name: 'Lionne', emoji: '🦁' },
  { code: 'lion', name: 'Lion', emoji: '🦁' },
];

// Table de correspondance code -> photo reelle (assets locaux, requires
// statiques necessaires pour que Metro embarque bien chaque image).
const AVATAR_IMAGES = {
  fourmi: require('../assets/images/avatars/fourmi.webp'),
  coccinelle: require('../assets/images/avatars/coccinelle.webp'),
  papillon: require('../assets/images/avatars/papillon.webp'),
  abeille: require('../assets/images/avatars/abeille.webp'),
  escargot: require('../assets/images/avatars/escargot.webp'),
  ver_luisant: require('../assets/images/avatars/ver_luisant.webp'),
  sauterelle: require('../assets/images/avatars/sauterelle.webp'),
  libellule: require('../assets/images/avatars/libellule.webp'),
  scarabee: require('../assets/images/avatars/scarabee.webp'),
  grillon: require('../assets/images/avatars/grillon.webp'),
  souris: require('../assets/images/avatars/souris.webp'),
  mulot: require('../assets/images/avatars/mulot.webp'),
  musaraigne: require('../assets/images/avatars/musaraigne.webp'),
  grenouille: require('../assets/images/avatars/grenouille.webp'),
  crapaud: require('../assets/images/avatars/crapaud.webp'),
  lezard: require('../assets/images/avatars/lezard.webp'),
  tetard: require('../assets/images/avatars/tetard.webp'),
  campagnol: require('../assets/images/avatars/campagnol.webp'),
  chenille: require('../assets/images/avatars/chenille.webp'),
  criquet: require('../assets/images/avatars/criquet.webp'),
  herisson: require('../assets/images/avatars/herisson.webp'),
  taupe: require('../assets/images/avatars/taupe.webp'),
  ecureuil: require('../assets/images/avatars/ecureuil.webp'),
  tamia: require('../assets/images/avatars/tamia.webp'),
  chauve_souris: require('../assets/images/avatars/chauve_souris.webp'),
  belette: require('../assets/images/avatars/belette.webp'),
  furet: require('../assets/images/avatars/furet.webp'),
  putois: require('../assets/images/avatars/putois.webp'),
  rat_des_champs: require('../assets/images/avatars/rat_des_champs.webp'),
  loir: require('../assets/images/avatars/loir.webp'),
  geai: require('../assets/images/avatars/geai.webp'),
  pie: require('../assets/images/avatars/pie.webp'),
  corbeau: require('../assets/images/avatars/corbeau.webp'),
  faucon_crecerelle: require('../assets/images/avatars/faucon_crecerelle.webp'),
  chouette: require('../assets/images/avatars/chouette.webp'),
  heron: require('../assets/images/avatars/heron.webp'),
  cigogne: require('../assets/images/avatars/cigogne.webp'),
  pelican: require('../assets/images/avatars/pelican.webp'),
  perruche: require('../assets/images/avatars/perruche.webp'),
  toucan: require('../assets/images/avatars/toucan.webp'),
  martre: require('../assets/images/avatars/martre.webp'),
  fouine: require('../assets/images/avatars/fouine.webp'),
  mangouste: require('../assets/images/avatars/mangouste.webp'),
  suricate: require('../assets/images/avatars/suricate.webp'),
  blaireau: require('../assets/images/avatars/blaireau.webp'),
  genette: require('../assets/images/avatars/genette.webp'),
  chacal: require('../assets/images/avatars/chacal.webp'),
  ragondin: require('../assets/images/avatars/ragondin.webp'),
  loutre: require('../assets/images/avatars/loutre.webp'),
  ocelot: require('../assets/images/avatars/ocelot.webp'),
  gazelle: require('../assets/images/avatars/gazelle.webp'),
  impala: require('../assets/images/avatars/impala.webp'),
  antilope: require('../assets/images/avatars/antilope.webp'),
  springbok: require('../assets/images/avatars/springbok.webp'),
  zebre: require('../assets/images/avatars/zebre.webp'),
  gnou: require('../assets/images/avatars/gnou.webp'),
  autruche: require('../assets/images/avatars/autruche.webp'),
  phacochere: require('../assets/images/avatars/phacochere.webp'),
  sanglier: require('../assets/images/avatars/sanglier.webp'),
  chevre_de_montagne: require('../assets/images/avatars/chevre_de_montagne.webp'),
  lievre: require('../assets/images/avatars/lievre.webp'),
  renard_des_neiges: require('../assets/images/avatars/renard_des_neiges.webp'),
  coyote: require('../assets/images/avatars/coyote.webp'),
  lynx: require('../assets/images/avatars/lynx.webp'),
  caracal: require('../assets/images/avatars/caracal.webp'),
  chat_sauvage: require('../assets/images/avatars/chat_sauvage.webp'),
  guepard: require('../assets/images/avatars/guepard.webp'),
  loup: require('../assets/images/avatars/loup.webp'),
  puma: require('../assets/images/avatars/puma.webp'),
  panthere: require('../assets/images/avatars/panthere.webp'),
  cerf: require('../assets/images/avatars/cerf.webp'),
  elan: require('../assets/images/avatars/elan.webp'),
  wapiti: require('../assets/images/avatars/wapiti.webp'),
  bison: require('../assets/images/avatars/bison.webp'),
  buffle_d_afrique: require('../assets/images/avatars/buffle_d_afrique.webp'),
  hippopotame: require('../assets/images/avatars/hippopotame.webp'),
  chameau: require('../assets/images/avatars/chameau.webp'),
  yack: require('../assets/images/avatars/yack.webp'),
  girafe: require('../assets/images/avatars/girafe.webp'),
  rhinoceros_noir: require('../assets/images/avatars/rhinoceros_noir.webp'),
  ours_brun: require('../assets/images/avatars/ours_brun.webp'),
  ours_noir: require('../assets/images/avatars/ours_noir.webp'),
  gorille: require('../assets/images/avatars/gorille.webp'),
  chimpanze: require('../assets/images/avatars/chimpanze.webp'),
  jaguar: require('../assets/images/avatars/jaguar.webp'),
  leopard: require('../assets/images/avatars/leopard.webp'),
  tigre_du_bengale: require('../assets/images/avatars/tigre_du_bengale.webp'),
  crocodile_du_nil: require('../assets/images/avatars/crocodile_du_nil.webp'),
  python: require('../assets/images/avatars/python.webp'),
  aigle_royal: require('../assets/images/avatars/aigle_royal.webp'),
  ours_polaire: require('../assets/images/avatars/ours_polaire.webp'),
  rhinoceros_blanc: require('../assets/images/avatars/rhinoceros_blanc.webp'),
  gorille_des_montagnes: require('../assets/images/avatars/gorille_des_montagnes.webp'),
  elephant_de_foret: require('../assets/images/avatars/elephant_de_foret.webp'),
  elephant_de_savane: require('../assets/images/avatars/elephant_de_savane.webp'),
  panthere_des_neiges: require('../assets/images/avatars/panthere_des_neiges.webp'),
  tigre_de_siberie: require('../assets/images/avatars/tigre_de_siberie.webp'),
  grizzly_geant: require('../assets/images/avatars/grizzly_geant.webp'),
  lionne: require('../assets/images/avatars/lionne.webp'),
  lion: require('../assets/images/avatars/lion.webp'),
};

function avatarRankFor(niveauGlobal) {
  return Math.min(100, Math.max(1, Math.floor((niveauGlobal ?? 0) / 10) + 1));
}

// Acces protege a AVATAR_CHAIN : un rang hors limites (0, negatif, ou au
// dela des 100 avatars) faisait planter l'app net (accès a .name/.code
// sur undefined). Ne devrait normalement jamais arriver (avatarRankFor
// est deja borne), mais summary.newRank peut venir d'un autre calcul -
// on se protege quoi qu'il arrive plutot que de faire planter le jeu en
// fin de session.
function avatarChainAt(rank) {
  const index = Math.min(AVATAR_CHAIN.length, Math.max(1, rank ?? 1)) - 1;
  return AVATAR_CHAIN[index] ?? AVATAR_CHAIN[0];
}

function avatarLabelFor(niveauGlobal) {
  const a = AVATAR_CHAIN[avatarRankFor(niveauGlobal) - 1];
  return a.emoji + ' ' + a.name;
}

// Prefixe utilise pour reperer qu'un avatar_personnel n'est pas un simple
// emoji mais le code d'une photo-trophee deja gagnee (ex: 'trophee:renard').
const AVATAR_TROPHEE_PREFIX = 'trophee:';

// Affichage unifie de l'avatar d'un profil, quelle que soit sa nature :
// photo perso (photo_url), photo-trophee gagnee en jeu (avatar_personnel
// prefixe 'trophee:'), ou simple emoji (avatar_personnel classique).
// Centralise ici pour eviter de dupliquer cette logique a chaque endroit
// ou l'avatar d'un profil est affiche.
function ProfilAvatarDisplay({ profil, size = 48, style }) {
  if (profil?.photo_url) {
    return (
      <Image
        source={{ uri: profil.photo_url }}
        style={[{ width: size, height: size, borderRadius: size / 2 }, style]}
      />
    );
  }
  const avatarPerso = profil?.avatar_personnel ?? '🐾';
  if (typeof avatarPerso === 'string' && avatarPerso.startsWith(AVATAR_TROPHEE_PREFIX)) {
    const code = avatarPerso.slice(AVATAR_TROPHEE_PREFIX.length);
    const source = AVATAR_IMAGES[code];
    if (source) {
      return (
        <Image
          source={source}
          style={[{ width: size, height: size, borderRadius: size / 2 }, style]}
        />
      );
    }
  }
  return <Text style={[{ fontSize: size * 0.7, textAlign: 'center' }, style]}>{avatarPerso}</Text>;
}

// ============================================================
// Fin de session partagee entre tous les mini-jeux :
// enregistre la progression, avance le niveau global, verifie
// un changement d'echelon d'avatar et une recompense parentale.
// ============================================================
// ============================================================
// Controle parental : reglages et verification du temps de jeu
// ============================================================
async function getParametresParentaux(familleId) {
  const { data } = await supabase
    .from('parametres_parentaux')
    .select('*')
    .eq('famille_id', familleId)
    .maybeSingle();
  if (data) return data;

  const { data: created } = await supabase
    .from('parametres_parentaux')
    .insert({ famille_id: familleId })
    .select('*')
    .single();
  return created;
}

async function getTodayPlaySeconds(profilId) {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const { data } = await supabase
    .from('sessions_jeu')
    .select('duree_secondes')
    .eq('profil_id', profilId)
    .gte('debut', startOfDay.toISOString());

  return (data ?? []).reduce((sum, row) => sum + (row.duree_secondes ?? 0), 0);
}

// Charge le budget de temps du jour pour un profil : temps deja joue + limite reglee.
function useTimeBudget(profil, reloadKey) {
  const [totalAllowed, setTotalAllowed] = useState(null);
  const [baseRemaining, setBaseRemaining] = useState(null);
  const [expectedPin, setExpectedPin] = useState(null);

  useEffect(() => {
    (async () => {
      // Le temps de jeu est propre a CHAQUE enfant (pas partage entre les
      // profils) : on relit toujours la valeur la plus fraiche du profil.
      const [parametres, profilFrais, seconds] = await Promise.all([
        getParametresParentaux(profil.famille_id),
        supabase.from('profils_enfants').select('minutes_max_jour').eq('id', profil.id).maybeSingle(),
        getTodayPlaySeconds(profil.id),
      ]);
      const minutes = profilFrais?.data?.minutes_max_jour ?? profil.minutes_max_jour ?? 30;
      const total = minutes * 60;
      setTotalAllowed(total);
      setBaseRemaining(Math.max(0, total - seconds));
      setExpectedPin(parametres?.code_validation ?? null);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profil.famille_id, profil.id, reloadKey]);

  return { totalAllowed, baseRemaining, expectedPin };
}

// Fait defiler un compte a rebours en direct, seconde par seconde, a partir d'une base.
function useLiveCountdown(baseSeconds) {
  const [seconds, setSeconds] = useState(baseSeconds ?? 0);

  useEffect(() => {
    setSeconds(baseSeconds ?? 0);
  }, [baseSeconds]);

  useEffect(() => {
    const id = setInterval(() => {
      setSeconds((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, []);

  return seconds;
}

function formatMinutesSeconds(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds ?? 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

// Degrade continu vert -> orange -> rouge selon la proportion de temps restant.
function gaugeColorFor(ratio) {
  const green = [63, 174, 107]; // colors.success
  const yellow = [245, 166, 35]; // colors.gold
  const red = [232, 93, 93]; // colors.error

  let from = green;
  let to = yellow;
  let localRatio = 1;
  if (ratio <= 0.5) {
    from = yellow;
    to = red;
    localRatio = ratio / 0.5;
  } else {
    localRatio = (ratio - 0.5) / 0.5;
  }

  const mix = (a, b, t) => Math.round(a + (b - a) * t);
  const [r, g, b] = [
    mix(from[0], to[0], 1 - localRatio),
    mix(from[1], to[1], 1 - localRatio),
    mix(from[2], to[2], 1 - localRatio),
  ];
  return `rgb(${r}, ${g}, ${b})`;
}

function TimeGaugeBar({ remainingSeconds, totalSeconds, compact }) {
  const ratio = totalSeconds > 0 ? Math.max(0, Math.min(1, remainingSeconds / totalSeconds)) : 0;
  if (compact) {
    return (
      <View style={styles.liveGaugeCompactRow}>
        <View style={styles.gaugeTrackCompact}>
          <View
            style={[
              styles.gaugeFill,
              { width: `${ratio * 100}%`, backgroundColor: gaugeColorFor(ratio) },
            ]}
          />
        </View>
        <Text style={styles.liveGaugeTextCompact}>⏳ {formatMinutesSeconds(remainingSeconds)}</Text>
      </View>
    );
  }
  return (
    <View style={styles.liveGaugeBox}>
      <View style={styles.gaugeTrack}>
        <View
          style={[
            styles.gaugeFill,
            { width: `${ratio * 100}%`, backgroundColor: gaugeColorFor(ratio) },
          ]}
        />
      </View>
      <Text style={styles.liveGaugeText}>⏳ {formatMinutesSeconds(remainingSeconds)}</Text>
    </View>
  );
}

async function computeNextRung({ profil, miniJeuId, currentRung, erreursTotal, totalRounds, tempsMoyenParManche, maxRung }) {
  const effectiveMaxRung = maxRung ?? MAX_CONTENT_RUNG;
  const { data: existing } = await supabase
    .from('progression')
    .select('details, temps_reference_secondes, echecs_consecutifs')
    .eq('profil_id', profil.id)
    .eq('mini_jeu_id', miniJeuId)
    .maybeSingle();

  const oldStreak = existing?.details?.streak ?? 0;
  const reference = existing?.temps_reference_secondes ?? null;
  const oldEchecs = existing?.echecs_consecutifs ?? 0;
  const oldStreakRapideBon = existing?.details?.streakRapideBon ?? 0;
  const oldTempsMoyenHistorique = existing?.details?.tempsMoyenHistorique ?? null;
  const oldNbSessionsHistorique = existing?.details?.nbSessionsHistorique ?? 0;
  const oldDropStreak = existing?.details?.dropStreak ?? 0;
  let newStreak = 0;
  let newRung = currentRung;
  let newReference = reference;
  let newEchecs = 0;
  let newDropStreak = oldDropStreak;

  // Calibrage rapide : quand l'enfant enchaine les sessions parfaites (ex:
  // il a en realite 2 classes d'avance sur son niveau assigne), on saute de
  // plus en plus de crans d'un coup au lieu de toujours +1 - sinon il faut
  // des dizaines de manches triviales avant de trouver le vrai niveau ou
  // "ca coince", ce qui est decourageant pour rien. Meme logique inversee
  // quand l'enfant enchaine les vraies difficultes : on redescend de plus
  // en plus vite pour trouver le bon niveau au lieu de s'acharner cran par
  // cran. Des qu'une session casse la serie (ni parfaite, ni vraiment ratee),
  // on repart de zero des deux cotes : la "zone ou ca coince" est trouvee.
  const CALIBRAGE_JUMP_MAX = 6;
  function jumpFor(streakCount) {
    return Math.min(CALIBRAGE_JUMP_MAX, Math.pow(2, Math.max(0, streakCount - 1)));
  }

  // La vitesse n'est plus un critere qui bloque la montee de niveau : plus
  // le niveau grimpe, plus le contenu est difficile, donc plus il est normal
  // de repondre plus lentement meme en etant juste. Seul le zero faute compte.
  // Le temps de reference reste suivi (utile ailleurs), mais ne conditionne
  // plus jamais la progression.
  let raison;
  if (erreursTotal === 0) {
    // Session parfaite : la remontee s'accelere, quel que soit le temps mis.
    newStreak = oldStreak + 1;
    newDropStreak = 0; // une reussite claire = on n'est plus en train de chuter
    const jump = jumpFor(newStreak);
    newRung = Math.min(effectiveMaxRung, currentRung + jump);
    if (tempsMoyenParManche != null) {
      // Le temps de reference continue d'etre suivi a titre informatif.
      newReference = reference == null
        ? tempsMoyenParManche
        : Math.round((reference * 2 + tempsMoyenParManche) / 3);
    }
    raison = 'parfait_rapide';
  } else if (erreursTotal >= 3) {
    // Vraie difficulte rencontree : on laisse le temps de s'habituer au
    // niveau actuel plutot que de redescendre des le premier coup dur -
    // il faut 3 sessions en echec d'affilee avant de reculer d'un cran.
    newStreak = 0;
    const echecsCumules = oldEchecs + 1;
    if (echecsCumules >= 3) {
      newDropStreak = oldDropStreak + 1;
      const jump = jumpFor(newDropStreak);
      newRung = Math.max(1, currentRung - jump);
      newEchecs = 0;
      raison = 'erreurs_beaucoup';
    } else {
      newRung = currentRung;
      newEchecs = echecsCumules;
      raison = 'echec_protege';
    }
  } else {
    // Quelques erreurs, sans plus : on reste sur place, sans casser un futur enchainement.
    newStreak = 0;
    newDropStreak = 0; // zone stable trouvee, plus de calibrage accelere a partir d'ici
    newRung = currentRung;
    raison = 'erreurs_quelques';
  }

  // --- Detection "rapide + bon niveau" (precipitation par ennui) ---
  // Meme logique que pour computeStreakRung : on compare cette session a la
  // moyenne HISTORIQUE personnelle de l'enfant sur ce jeu, pas a un seuil
  // fixe. Ne s'applique que si la session n'etait pas deja parfaite (deja
  // gere ci-dessus) et n'a pas revele une vraie difficulte (erreursTotal
  // >= 3, deja gere ci-dessus non plus). Sert a distinguer un enfant qui va
  // vite par lassitude (peu d'erreurs, tres rapide par rapport a son
  // habitude) d'un enfant qui a besoin de ralentir.
  let newStreakRapideBon = oldStreakRapideBon;
  let newTempsMoyenHistorique = oldTempsMoyenHistorique;
  let newNbSessionsHistorique = oldNbSessionsHistorique;

  if (erreursTotal > 0 && erreursTotal < 3 && tempsMoyenParManche != null && totalRounds) {
    const tauxErreurs = erreursTotal / totalRounds;
    const assezRapide =
      oldTempsMoyenHistorique != null &&
      oldNbSessionsHistorique >= RAPIDE_ENNUI_MIN_SESSIONS_HISTORIQUE &&
      tempsMoyenParManche <= oldTempsMoyenHistorique * RAPIDE_ENNUI_SEUIL_VITESSE;
    if (assezRapide && tauxErreurs <= RAPIDE_ENNUI_RATIO_ERREURS_MAX) {
      newStreakRapideBon = oldStreakRapideBon + 1;
      if (newStreakRapideBon >= 2 && currentRung < effectiveMaxRung) {
        newRung = currentRung + 1;
        newStreakRapideBon = 0;
        raison = 'rapide_et_bon_deux_fois';
      } else {
        raison = 'rapide_et_bon_une_fois';
      }
    } else {
      newStreakRapideBon = 0;
    }
  } else if (erreursTotal === 0) {
    newStreakRapideBon = 0; // deja gere par le streak de reussites parfaites
  }

  if (tempsMoyenParManche != null) {
    if (newTempsMoyenHistorique == null) {
      newTempsMoyenHistorique = tempsMoyenParManche;
      newNbSessionsHistorique = 1;
    } else {
      const poids = Math.min(newNbSessionsHistorique, 20);
      newTempsMoyenHistorique = (newTempsMoyenHistorique * poids + tempsMoyenParManche) / (poids + 1);
      newNbSessionsHistorique = Math.min(newNbSessionsHistorique + 1, 20);
    }
  }

  const direction = newRung > currentRung ? 'up' : newRung < currentRung ? 'down' : 'same';
  return {
    newRung, newStreak, newReference, newEchecs, rungChanged: newRung !== currentRung, direction, raison,
    streakRapideBon: newStreakRapideBon,
    tempsMoyenHistorique: newTempsMoyenHistorique,
    nbSessionsHistorique: newNbSessionsHistorique,
    dropStreak: newDropStreak,
  };
}

// Verifie si TOUS les jeux "reels" (non-bonus) d'une zone ont atteint au
// moins 50% de leur plafond de niveau pour ce profil ; si oui et que ce
// n'est pas deja debloque, debloque definitivement le jeu bonus de cette
// zone. Appele apres chaque fin de session, quel que soit le jeu.
// Verifie l'avancement d'un profil sur tous les jeux "reels" (non-bonus)
// d'une zone, et debloque definitivement le jeu bonus quand le jeu le
// moins avance atteint 80% de son plafond. Retourne aussi le pourcentage
// (le plus bas parmi les jeux de la zone) pour piloter les seuils
// intermediaires : a 40%, on annonce qu'un jeu va bientot se debloquer ;
// a 60%, le jeu apparait deja verrouille sur la carte (voir SentierScreen,
// qui refait ce calcul cote affichage) ; a 80%, il se debloque pour de bon.
async function checkZoneBonusUnlock(profilId, miniJeuId, niveauDefaut) {
  try {
    const { data: jeu } = await supabase.from('mini_jeux').select('competence').eq('id', miniJeuId).maybeSingle();
    const competence = jeu?.competence;
    if (!competence) return { competence: null, percent: 0, unlocked: false, dejaDebloque: false };

    const { data: dejaDebloque } = await supabase
      .from('bonus_debloques')
      .select('zone_competence')
      .eq('profil_id', profilId)
      .eq('zone_competence', competence)
      .maybeSingle();

    const percent = await computeZoneProgressPercent(profilId, competence, niveauDefaut);
    if (dejaDebloque) return { competence, percent, unlocked: false, dejaDebloque: true };

    if (percent >= 0.8) {
      await supabase
        .from('bonus_debloques')
        .upsert({ profil_id: profilId, zone_competence: competence }, { onConflict: 'profil_id,zone_competence' });
      return { competence, percent, unlocked: true, dejaDebloque: false };
    }
    return { competence, percent, unlocked: false, dejaDebloque: false };
  } catch (e) {
    return { competence: null, percent: 0, unlocked: false, dejaDebloque: false };
  }
}

// Calcule le pourcentage d'avancement d'une zone pour un profil : le plus
// bas parmi tous les jeux "reels" (non-bonus) de la zone (celui qui traine
// determine quand la zone entiere est consideree comme prete).
//
// Le plafond utilise pour ce calcul n'est PAS le plafond absolu du jeu
// (qui peut aller jusqu'a fin CM2), mais la fin de l'annee scolaire EN
// COURS de l'enfant (niveau_defaut). Sans ca, un enfant de MS ou GS
// devrait quasiment finir tout le primaire avant de voir apparaitre un
// jeu bonus - ce qui prendrait des annees au lieu de quelques semaines ou
// mois, et perdrait tout effet motivant. Si l'enfant depasse ensuite son
// annee, il aura de toute facon deja debloque le jeu bien avant.
async function computeZoneProgressPercent(profilId, competence, niveauDefaut) {
  const { data: jeuxZone } = await supabase
    .from('mini_jeux')
    .select('id, code')
    .eq('competence', competence)
    .eq('est_bonus', false);
  if (!jeuxZone || jeuxZone.length === 0) return 0;

  const ids = jeuxZone.map((j) => j.id);
  const { data: progRows } = await supabase
    .from('progression')
    .select('mini_jeu_id, palier_actuel')
    .eq('profil_id', profilId)
    .in('mini_jeu_id', ids);
  const progByJeu = Object.fromEntries((progRows ?? []).map((r) => [r.mini_jeu_id, r.palier_actuel]));

  const plafondAnneeEnCours = rungFromGradeAndPalier(niveauDefaut ?? 'ms', 3);
  const pourcentages = jeuxZone.map((j) => {
    const palier = progByJeu[j.id] ?? 0;
    const maxJeu = ZONE_GAME_MAX_RUNG[j.code] ?? MAX_CONTENT_RUNG;
    const cible = Math.min(maxJeu, plafondAnneeEnCours);
    return Math.max(0, Math.min(1, palier / cible));
  });
  return Math.min(...pourcentages);
}

async function completeSession({ profil, miniJeuId, currentRung, erreursTotal, dureeSecondes, totalRounds, startedAt, tempsMoyenParManche, maxRung, precomputedRung }) {
  // Robustesse : quoi qu'il arrive (probleme reseau, ligne manquante...),
  // on ne laisse JAMAIS l'enfant bloque sur l'ecran de jeu. Chaque etape
  // est protegee individuellement pour que les suivantes puissent continuer.
  let newRung = currentRung;
  let newStreak = 0;
  let newReference = null;
  let newEchecs = 0;
  let rungChanged = false;
  let direction = 'same';
  let raison = 'erreurs_quelques';
  let newDetails = null;
  if (precomputedRung) {
    // Certains jeux (ex: Les Cachettes de Luma) ont leur propre regle de
    // progression et ont deja calcule le nouveau cran eux-memes : on saute
    // le calcul standard base sur computeNextRung.
    newRung = precomputedRung.newRung;
    rungChanged = newRung !== currentRung;
    direction = precomputedRung.direction ?? 'same';
    raison = precomputedRung.raison ?? 'erreurs_quelques';
    newDetails = precomputedRung.details ?? { streak: newStreak };
  } else {
    try {
      const result = await computeNextRung({
        profil, miniJeuId, currentRung, erreursTotal, totalRounds, tempsMoyenParManche, maxRung,
      });
      newRung = result.newRung;
      newStreak = result.newStreak;
      newReference = result.newReference;
      newEchecs = result.newEchecs;
      rungChanged = result.rungChanged;
      direction = result.direction;
      raison = result.raison;
      newDetails = {
        streak: newStreak,
        streakRapideBon: result.streakRapideBon,
        tempsMoyenHistorique: result.tempsMoyenHistorique,
        nbSessionsHistorique: result.nbSessionsHistorique,
        dropStreak: result.dropStreak,
      };
    } catch (e) {
      // On garde le cran actuel si le calcul echoue.
    }
  }

  try {
    await supabase
      .from('progression')
      .upsert(
        {
          profil_id: profil.id,
          mini_jeu_id: miniJeuId,
          palier_actuel: newRung,
          details: newDetails ?? { streak: newStreak },
          temps_reference_secondes: newReference,
          echecs_consecutifs: newEchecs,
        },
        { onConflict: 'profil_id,mini_jeu_id' }
      );
  } catch (e) {
    // Non bloquant : le cran ne sera pas sauvegarde cette fois, mais le jeu continue.
  }

  try {
    await supabase.from('sessions_jeu').insert({
      profil_id: profil.id,
      mini_jeu_id: miniJeuId,
      debut: new Date(startedAt).toISOString(),
      duree_secondes: dureeSecondes,
      manches_jouees: totalRounds,
      erreurs_total: erreursTotal,
    });
  } catch (e) {
    // Non bloquant : la session continue meme si l'historique n'est pas enregistre.
  }

  try {
    await supabase.from('jours_actifs').insert({
      profil_id: profil.id,
      date: new Date().toISOString().slice(0, 10),
    });
  } catch (e) {
    // Non bloquant.
  }

  let newNiveau = profil.niveau_global ?? 0;
  let previousRank = avatarRankFor(newNiveau);
  let newRank = previousRank;
  try {
    const { data: profilRow } = await supabase
      .from('profils_enfants')
      .select('niveau_global')
      .eq('id', profil.id)
      .maybeSingle();

    const previousNiveau = profilRow?.niveau_global ?? profil.niveau_global ?? 0;
    newNiveau = previousNiveau + 1;
    previousRank = avatarRankFor(previousNiveau);
    newRank = avatarRankFor(newNiveau);

    await supabase
      .from('profils_enfants')
      .update({ niveau_global: newNiveau })
      .eq('id', profil.id);
  } catch (e) {
    // Non bloquant : l'avatar/niveau global ne progresse pas cette fois, mais le jeu continue.
  }

  let reward = null;
  try {
    const { data: rewardRow } = await supabase
      .from('recompenses_parentales')
      .select('*')
      .eq('profil_id', profil.id)
      .eq('niveau_declencheur', newNiveau)
      .eq('statut', 'a_faire')
      .maybeSingle();

    if (rewardRow) {
      reward = rewardRow;
      await supabase
        .from('recompenses_parentales')
        .update({ statut: 'fait' })
        .eq('id', rewardRow.id);
    }
  } catch (e) {
    // Non bloquant.
  }

  let ficheAnimal = null;
  const rankChanged = newRank !== previousRank;
  try {
    if (rankChanged) {
      const code = avatarChainAt(newRank).code;
      const { data: fiche } = await supabase
        .from('fiches_animaux')
        .select('*')
        .eq('code', code)
        .maybeSingle();
      ficheAnimal = fiche ?? null;
    }
  } catch (e) {
    // Non bloquant.
  }

  let bonusZone = null;
  if (miniJeuId) {
    bonusZone = await checkZoneBonusUnlock(profil.id, miniJeuId, profil.niveau_defaut);
  }

  return {
    newNiveau,
    rankChanged,
    newRank,
    reward,
    ficheAnimal,
    newRung,
    rungChanged,
    direction,
    raison,
    bonusZone,
  };
}

// Calcule la progression "2 reussites d'affilee" pour les jeux dont une
// session correspond a UNE activite complete plutot qu'a une serie de
// questions individuelles (Memory, Tri du Village, Puzzle du Moulin, la
// Frise du Temps, le Pont des Lettres) : une session terminee avec au
// plus 1 erreur compte comme une reussite ; 2 reussites d'affilee font
// monter d'un cran immediatement. Pas de mecanisme de descente ici (a la
// difference des Cachettes de Luma), pour rester simple et coherent avec
// le comportement deja existant du jeu Memory.
// PROTOTYPE (Pont des Lettres uniquement pour l'instant) : detection de la
// precipitation par ennui, distincte de l'incomprehension. On compare la
// duree moyenne de CETTE session a la moyenne HISTORIQUE personnelle de
// l'enfant sur ce jeu (pas un seuil fixe, pour s'adapter a chaque enfant et
// chaque jeu). Si la session est nettement plus rapide que son habitude ET
// que le nombre d'erreurs reste faible (sans etre "parfait"), on considere
// que l'enfant maitrise le contenu mais va vite par lassitude plutot que par
// difficulte. Deux sessions "rapide + bon niveau" d'affilee font monter le
// palier, exactement comme le streak de reussites parfaites existant - on
// evite de faire monter sur un seul coup de chance ou une session inhabituelle.
const RAPIDE_ENNUI_RATIO_ERREURS_MAX = 0.2; // jusqu'a 20% d'erreurs tolerees
const RAPIDE_ENNUI_SEUIL_VITESSE = 0.6; // session <= 60% du temps habituel
const RAPIDE_ENNUI_MIN_SESSIONS_HISTORIQUE = 3; // pas de comparaison fiable avant

async function computeStreakRung({
  profil, miniJeuId, currentRung, wasPerfect, maxRung,
  erreursTotal, totalRounds, dureeMoyenneManche, wasDifficile,
}) {
  let prog = null;
  try {
    const { data } = await supabase
      .from('progression')
      .select('details')
      .eq('profil_id', profil.id)
      .eq('mini_jeu_id', miniJeuId)
      .maybeSingle();
    prog = data;
  } catch (e) {
    // Non bloquant : on part de zero si la lecture echoue.
  }
  const detailsPrec = prog?.details ?? {};

  let streakActuel = wasPerfect ? 1 : 0;
  if (wasPerfect) streakActuel = (detailsPrec.reussitesConsecutives ?? 0) + 1;

  // --- Detection "rapide + bon niveau" (precipitation par ennui) ---
  // Uniquement calculee si l'appelant fournit les infos de duree (pour
  // l'instant, seul Pont des Lettres le fait - les autres jeux continuent a
  // fonctionner exactement comme avant, sans regression).
  let streakRapideBonActuel = detailsPrec.streakRapideBon ?? 0;
  let tempsMoyenHistorique = detailsPrec.tempsMoyenHistorique ?? null;
  let nbSessionsHistorique = detailsPrec.nbSessionsHistorique ?? 0;
  let rapideBonCetteSession = false;

  if (!wasPerfect && dureeMoyenneManche != null && totalRounds) {
    const tauxErreurs = (erreursTotal ?? 0) / totalRounds;
    const assezRapide =
      tempsMoyenHistorique != null &&
      nbSessionsHistorique >= RAPIDE_ENNUI_MIN_SESSIONS_HISTORIQUE &&
      dureeMoyenneManche <= tempsMoyenHistorique * RAPIDE_ENNUI_SEUIL_VITESSE;
    if (assezRapide && tauxErreurs <= RAPIDE_ENNUI_RATIO_ERREURS_MAX) {
      rapideBonCetteSession = true;
      streakRapideBonActuel += 1;
    } else {
      streakRapideBonActuel = 0;
    }
  } else if (wasPerfect) {
    streakRapideBonActuel = 0; // deja gere par le streak de reussites parfaites
  }

  // Mise a jour de la moyenne historique (moyenne glissante, plafonnee a 20
  // sessions prises en compte pour rester adaptable si l'enfant progresse).
  if (dureeMoyenneManche != null) {
    if (tempsMoyenHistorique == null) {
      tempsMoyenHistorique = dureeMoyenneManche;
      nbSessionsHistorique = 1;
    } else {
      const poids = Math.min(nbSessionsHistorique, 20);
      tempsMoyenHistorique = (tempsMoyenHistorique * poids + dureeMoyenneManche) / (poids + 1);
      nbSessionsHistorique = Math.min(nbSessionsHistorique + 1, 20);
    }
  }

  let newRung = currentRung;
  let newStreak = streakActuel;
  let newStreakRapideBon = streakRapideBonActuel;
  let raison = 'encore_un_effort';

  // Meme calibrage rapide que pour les autres jeux (computeNextRung) : le
  // saut grandit avec les reussites parfaites enchainees (1, 2, 4, 6 max)
  // au lieu de toujours viser exactement 2 reussites pour +1 cran.
  const CALIBRAGE_JUMP_MAX = 6;
  function jumpFor(streakCount) {
    return Math.min(CALIBRAGE_JUMP_MAX, Math.pow(2, Math.max(0, streakCount - 1)));
  }

  if (streakActuel >= 1 && currentRung < maxRung) {
    const jump = jumpFor(streakActuel);
    newRung = Math.min(maxRung, currentRung + jump);
    raison = 'parfait_rapide';
    // newStreak n'est PAS remis a zero : tant que les reussites parfaites
    // s'enchainent, le prochain saut est plus grand.
  } else if (streakRapideBonActuel >= 2 && currentRung < maxRung) {
    newRung = currentRung + 1;
    newStreakRapideBon = 0;
    raison = 'rapide_et_bon_deux_fois';
  } else if (rapideBonCetteSession) {
    raison = 'rapide_et_bon_une_fois';
  }

  // --- Redescente si l'enfant est en difficulte (nouveau, retour de
  // Thierry sur Boule qui Roule) ---
  // Retro-compatible : les autres jeux n'envoient pas "wasDifficile", donc
  // ce bloc ne change rien a leur comportement (le champ reste a 0).
  // Volontairement prudent : il faut 2 sessions difficiles DE SUITE pour
  // redescendre d'un seul cran (pas de chute brutale sur un coup de mou).
  let echecsConsecutifs = detailsPrec.echecsConsecutifs ?? 0;
  if (newRung === currentRung) { // ne redescend pas le meme tour qu'une montee
    if (wasDifficile) {
      echecsConsecutifs += 1;
      if (echecsConsecutifs >= 2 && currentRung > 1) {
        newRung = Math.max(1, currentRung - 1);
        echecsConsecutifs = 0;
        raison = 'redescente_difficulte';
      }
    } else {
      echecsConsecutifs = 0;
    }
  }

  return {
    newRung,
    direction: newRung > currentRung ? 'up' : newRung < currentRung ? 'down' : 'same',
    raison,
    details: {
      reussitesConsecutives: newStreak,
      streakRapideBon: newStreakRapideBon,
      tempsMoyenHistorique,
      nbSessionsHistorique,
      echecsConsecutifs,
    },
  };
}

// ============================================================
// Echelle continue de difficulte : fusionne niveau scolaire + palier
// en une seule suite de "crans", pour pouvoir depasser librement le
// niveau scolaire assigne si l'enfant reussit tres bien.
// ============================================================
const GRADE_ORDER = ['ms', 'gs', 'cp', 'ce1', 'ce2', 'cm1', 'cm2', '6e'];

// A augmenter au fur et a mesure qu'on ajoute du contenu pour les niveaux
// superieurs.
const MAX_CONTENT_RUNG = 24; // 6e, palier 3 - retour de Thierry : Jules a plafonne a 21 (cm2,3) dans plusieurs jeux, trop simple pour lui desormais

function rungFromGradeAndPalier(niveau, palier) {
  const idx = Math.max(0, GRADE_ORDER.indexOf(niveau));
  return idx * 3 + palier;
}

function gradeAndPalierFromRung(rung) {
  const clamped = Math.max(1, Math.min(rung, MAX_CONTENT_RUNG));
  const idx = Math.floor((clamped - 1) / 3);
  const palier = ((clamped - 1) % 3) + 1;
  return { niveau: GRADE_ORDER[Math.min(idx, GRADE_ORDER.length - 1)], palier };
}

// Plafonds de niveau par jeu, necessaires pour calculer le "50%" du
// systeme de deblocage des jeux bonus par zone - a completer au fur et a
// mesure qu'on ajoute des zones. Par defaut, on utilise MAX_CONTENT_RUNG
// pour les jeux non listes ici.
const ZONE_GAME_MAX_RUNG = {
  corps_humain: rungFromGradeAndPalier('ce2', 3),
};

// Lettre de niveau scolaire (A=MS, B=GS, C=CP, D=CE1, E=CE2, F=CM1, G=CM2)
// suivie du cran (1 a 3), pour un reperage visuel rapide sur la carte -
// ex: "A-2" = Moyenne Section, cran 2.
const NIVEAU_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
function letterCranFromRung(rung) {
  const { niveau, palier } = gradeAndPalierFromRung(rung);
  const idx = GRADE_ORDER.indexOf(niveau);
  const letter = NIVEAU_LETTERS[idx] ?? '?';
  return `${letter}-${palier}`;
}

function rungLabel(rung) {
  const { niveau, palier } = gradeAndPalierFromRung(rung);
  const label = NIVEAU_LABELS[niveau] ?? niveau.toUpperCase();
  return `${label} · palier ${palier}`;
}

const NIVEAU_LABELS = {
  ms: 'Moyenne Section',
  gs: 'Grande Section',
  cp: 'CP',
  ce1: 'CE1',
  ce2: 'CE2',
  cm1: 'CM1',
  cm2: 'CM2',
  '6e': '6e',
};

const NIVEAU_CHOICES = [
  { value: 'ms', label: 'Moyenne Section' },
  { value: 'gs', label: 'Grande Section' },
  { value: 'cp', label: 'CP' },
];

const AVATAR_CHOICES = ['🦓', '🐼', '🦒', '🐨', '🐯', '🐘', '🦔', '🦋', '🦜', '🐻', '🦘', '🐢'];

// Pool des avatars de securite (distincts des animaux ci-dessus et de la
// chaine de progression AVATAR_CHAIN) : formes et objets colores simples,
// utilises uniquement pour la verification d'identite au lancement de
// l'app. 30 au total.
const SECURITY_AVATARS = [
  '⭐', '🌙', '☀️', '🌈', '☂️', '🎈', '🎁', '🎀', '🔑', '🎲',
  '🧩', '🎯', '🚀', '⚽', '🏀', '🎾', '🎨', '🎵', '🔔', '🧸',
  '🪁', '🍭', '🍬', '🍩', '🎪', '🎡', '🎠', '🧃', '🧊', '🚂',
];

// Petite fenetre pour choisir un avatar du jeu (utilisee a la creation
// et pour changer la photo d'un profil existant).
// Petite fenetre pour choisir un avatar du jeu (utilisee a la creation
// et pour changer la photo d'un profil existant). Si un profil est fourni,
// propose en plus les photos-trophees deja gagnees par l'enfant (chaine
// AVATAR_CHAIN jusqu'a son rang actuel), en plus des emojis generiques.
function AvatarPickerModal({ visible, onClose, onPick, profil }) {
  const [trophees, setTrophees] = useState([]);

  useEffect(() => {
    if (!visible || !profil) { setTrophees([]); return; }
    const rank = avatarRankFor(profil.niveau_global ?? 0);
    setTrophees(AVATAR_CHAIN.slice(0, rank).reverse()); // le plus recent en premier
  }, [visible, profil]);

  return (
    <Modal visible={visible} animationType="fade" transparent>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>Choisir un avatar</Text>
          <ScrollView style={{ maxHeight: 380 }}>
            {trophees.length > 0 && (
              <>
                <Text style={styles.avatarPickerSectionTitle}>🏆 Mes trophées gagnés</Text>
                <View style={styles.avatarGrid}>
                  {trophees.map((a) => (
                    <Pressable
                      key={a.code}
                      style={styles.avatarTile}
                      onPress={() => {
                        onPick(AVATAR_TROPHEE_PREFIX + a.code);
                        onClose();
                      }}
                    >
                      <Image source={AVATAR_IMAGES[a.code]} style={{ width: 44, height: 44, borderRadius: 22 }} />
                    </Pressable>
                  ))}
                </View>
                <Text style={styles.avatarPickerSectionTitle}>Avatars simples</Text>
              </>
            )}
            <View style={styles.avatarGrid}>
              {AVATAR_CHOICES.map((a) => (
                <Pressable
                  key={a}
                  style={styles.avatarTile}
                  onPress={() => {
                    onPick(a);
                    onClose();
                  }}
                >
                  <Text style={{ fontSize: 22 }}>{a}</Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>
          <Pressable onPress={onClose}>
            <Text style={styles.cancelText}>Annuler</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

// ============================================================
// Écran : Auth (parent)
// ============================================================
function AuthScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState('signin');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  async function handleSubmit() {
    setError(null);
    if (!email.trim() || !password) {
      setError('Merci de remplir votre email et votre mot de passe.');
      return;
    }
    setLoading(true);
    try {
      if (mode === 'signin') {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signInError) throw signInError;
      } else {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
        });
        if (signUpError) throw signUpError;
        if (data.user) {
          await supabase.from('familles').insert({ parent_user_id: data.user.id });
        }
      }
    } catch (e) {
      setError(e.message ?? "Une erreur est survenue, réessayez.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.authContainer}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={styles.heroBanner}>
        <View style={styles.heroDuo}>
          <BouncingWrap><Noisette size={64} /></BouncingWrap>
          <BouncingWrap><Maestro size={58} /></BouncingWrap>
        </View>
        <Text style={styles.authTitle}>🌲 Kid Crack</Text>
        <SpeechBubble text="Bienvenue dans la Forêt des Murmures !" />
      </View>
      <Text style={styles.authSubtitle}>Espace parent</Text>

      <TextInput
        style={styles.input}
        placeholder="Email"
        autoCapitalize="none"
        keyboardType="email-address"
        value={email}
        onChangeText={setEmail}
      />
      <TextInput
        style={styles.input}
        placeholder="Mot de passe"
        secureTextEntry
        value={password}
        onChangeText={setPassword}
      />

      {error && <Text style={styles.error}>{error}</Text>}

      <Pressable style={styles.button} onPress={handleSubmit} disabled={loading}>
        {loading ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={styles.buttonText}>
            {mode === 'signin' ? 'Se connecter' : "Créer mon compte"}
          </Text>
        )}
      </Pressable>

      <Pressable onPress={() => setMode(mode === 'signin' ? 'signup' : 'signin')}>
        <Text style={styles.switchMode}>
          {mode === 'signin'
            ? "Pas encore de compte ? Créez-en un"
            : 'Déjà un compte ? Connectez-vous'}
        </Text>
      </Pressable>
    </KeyboardAvoidingView>
  );
}

// ============================================================
// Écran : Sélection de profil ("Qui joue ?")
// ============================================================
// ============================================================
// Ecran : verification de l'avatar de securite (juste apres avoir
// touche un profil, avant d'entrer dans la carte). Objectif : eviter
// qu'un enfant tombe par erreur sur le profil d'un frere/soeur, ou
// reprenne seul l'app pendant une pause imposee. Entierement vocal.
// ============================================================
function SecurityAvatarCheckScreen({ route, navigation }) {
  const { profil } = route.params;
  const [checking, setChecking] = useState(true);
  const [lockedUntil, setLockedUntil] = useState(null);
  const [attempt, setAttempt] = useState(1); // essai en cours : 1, 2 ou 3
  const [choices, setChoices] = useState([]);
  const [showGate, setShowGate] = useState(false);
  const [expectedPin, setExpectedPin] = useState(null);
  const remainingLockSeconds = useLiveCountdown(
    lockedUntil ? Math.max(0, Math.round((new Date(lockedUntil) - Date.now()) / 1000)) : 0
  );

  function buildChoices() {
    const decoys = shuffle(SECURITY_AVATARS.filter((a) => a !== profil.avatar_securite)).slice(0, 9);
    return shuffle([profil.avatar_securite, ...decoys]);
  }

  useEffect(() => {
    (async () => {
      const { data: fresh } = await supabase
        .from('profils_enfants')
        .select('verif_locked_until')
        .eq('id', profil.id)
        .maybeSingle();
      const until = fresh?.verif_locked_until;
      if (until && new Date(until) > new Date()) {
        setLockedUntil(until);
      } else {
        setChoices(buildChoices());
        speakSmart(`${speechFriendlyName(profil.prenom)}, retrouve ton avatar secret !`);
      }
      setChecking(false);
      getParametresParentaux(profil.famille_id).then((p) => setExpectedPin(p?.code_validation ?? null));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function lockProfile() {
    const until = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    await supabase.from('profils_enfants').update({ verif_locked_until: until }).eq('id', profil.id);
    setLockedUntil(until);
    speakSmart("C'est bloqué pour un petit moment. Va voir un adulte si tu as besoin d'aide.");
  }

  function onPick(emoji) {
    if (emoji === profil.avatar_securite) {
      speakSmart("Bravo, c'est bien toi !");
      navigation.replace('WorldMap', { profil });
      return;
    }
    if (attempt >= 3) {
      lockProfile();
      return;
    }
    const nextAttempt = attempt + 1;
    setAttempt(nextAttempt);
    setChoices(buildChoices());
    if (nextAttempt === 3) {
      speakSmart("Attention, c'est ta dernière chance !");
    } else {
      speakSmart("Ce n'est pas celui-là, essaie encore.");
    }
  }

  if (checking) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.mossDeep} />
      </View>
    );
  }

  if (lockedUntil) {
    return (
      <View style={styles.center}>
        <Text style={{ fontSize: 40, marginBottom: 12 }}>🔒</Text>
        <Text style={{ fontSize: 18, fontWeight: '800', color: colors.mossDeep, textAlign: 'center', paddingHorizontal: 24 }}>
          Profil bloqué pour l'instant
        </Text>
        {remainingLockSeconds > 0 ? (
          <Text style={{ marginTop: 8, color: colors.ink, opacity: 0.7 }}>
            Réessaie dans {formatMinutesSeconds(remainingLockSeconds)}
          </Text>
        ) : (
          <Pressable
            style={[styles.button, { marginTop: 16 }]}
            onPress={async () => {
              setLockedUntil(null);
              setAttempt(1);
              setChoices(buildChoices());
            }}
          >
            <Text style={styles.buttonText}>Réessayer</Text>
          </Pressable>
        )}
        <Pressable style={{ marginTop: 20 }} onPress={() => setShowGate(true)}>
          <Text style={{ color: colors.ink, opacity: 0.6, fontWeight: '600' }}>👪 Je suis un parent</Text>
        </Pressable>
        <Pressable style={{ marginTop: 14 }} onPress={() => navigation.goBack()}>
          <Text style={{ color: colors.ink, opacity: 0.5 }}>‹ Retour aux profils</Text>
        </Pressable>

        <ParentGateModal
          visible={showGate}
          expectedPin={expectedPin}
          skipTimeStep
          onCancel={() => setShowGate(false)}
          onSuccess={async () => {
            await supabase.from('profils_enfants').update({ verif_locked_until: null }).eq('id', profil.id);
            setShowGate(false);
            setLockedUntil(null);
            setAttempt(1);
            setChoices(buildChoices());
          }}
        />
      </View>
    );
  }

  return (
    <View style={styles.center}>
      <BouncingWrap><Luma size={64} /></BouncingWrap>
      <Text style={{ fontSize: 18, fontWeight: '800', color: colors.mossDeep, textAlign: 'center', marginTop: 12, paddingHorizontal: 24 }}>
        Retrouve ton avatar secret !
      </Text>
      <Pressable
        style={[styles.listenButton, { marginTop: 10 }]}
        onPress={() => speakSmart(`${speechFriendlyName(profil.prenom)}, retrouve ton avatar secret !`)}
      >
        <Text style={styles.listenText}>🎤 Réécouter</Text>
      </Pressable>

      <View style={[styles.avatarGrid, { marginTop: 20, paddingHorizontal: 16 }]}>
        {choices.map((a, i) => (
          <Pressable key={i} style={styles.avatarTile} onPress={() => onPick(a)}>
            <Text style={{ fontSize: 26 }}>{a}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}


// ============================================================
// Ecran : configuration de l'avatar de securite pour un profil qui
// n'en a pas encore (cree avant l'ajout de cette fonctionnalite).
// Propose une seule fois, la premiere fois que ce profil est touche ;
// une fois choisi, on enchaine directement sur la carte (pas besoin de
// revalider tout de suite, l'enfant vient de le choisir lui-meme).
// ============================================================
function SecurityAvatarSetupScreen({ route, navigation }) {
  const { profil } = route.params;
  const [choices] = useState(() => shuffle(SECURITY_AVATARS).slice(0, 10));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    speakSmart(`${speechFriendlyName(profil.prenom)}, choisis ton avatar secret ! Tu devras le retrouver à chaque fois que tu ouvres l'application.`);
  }, []);

  async function onPick(emoji) {
    if (saving) return;
    setSaving(true);
    await supabase.from('profils_enfants').update({ avatar_securite: emoji }).eq('id', profil.id);
    navigation.replace('WorldMap', { profil: { ...profil, avatar_securite: emoji } });
  }

  return (
    <View style={styles.center}>
      <BouncingWrap><Luma size={64} /></BouncingWrap>
      <Text style={{ fontSize: 18, fontWeight: '800', color: colors.mossDeep, textAlign: 'center', marginTop: 12, paddingHorizontal: 24 }}>
        Choisis ton avatar secret !
      </Text>
      <Text style={{ fontSize: 13, color: colors.ink, opacity: 0.6, textAlign: 'center', marginTop: 4, paddingHorizontal: 32 }}>
        Tu devras le retrouver à chaque fois que tu ouvres l'application.
      </Text>
      <Pressable
        style={[styles.listenButton, { marginTop: 10 }]}
        onPress={() => speakSmart(`${speechFriendlyName(profil.prenom)}, choisis ton avatar secret !`)}
      >
        <Text style={styles.listenText}>🎤 Réécouter</Text>
      </Pressable>

      <View style={[styles.avatarGrid, { marginTop: 20, paddingHorizontal: 16, opacity: saving ? 0.5 : 1 }]}>
        {choices.map((a) => (
          <Pressable key={a} style={styles.avatarTile} onPress={() => onPick(a)} disabled={saving}>
            <Text style={{ fontSize: 26 }}>{a}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}


function ProfileSelectScreen({ navigation }) {
  const [profils, setProfils] = useState([]);
  const [loading, setLoading] = useState(true);
  const [familleId, setFamilleId] = useState(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [avatarPickerFor, setAvatarPickerFor] = useState(null);
  const [expectedPin, setExpectedPin] = useState(null);
  const [pendingPhoto, setPendingPhoto] = useState(null); // { profilId, choix } en attente du code parent

  useEffect(() => {
    if (!familleId) return;
    (async () => {
      const parametres = await getParametresParentaux(familleId);
      setExpectedPin(parametres?.code_validation ?? null);
    })();
  }, [familleId]);

  const loadingProfilsRef = useRef(false);
  const loadProfils = useCallback(async () => {
    setLoading(true);
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      setLoading(false);
      return;
    }
    if (loadingProfilsRef.current) return;
    loadingProfilsRef.current = true;
    const pickFamille = async () => {
      const { data: rows } = await supabase
        .from('familles')
        .select('id')
        .eq('parent_user_id', userData.user.id)
        .order('created_at', { ascending: true })
        .limit(1);
      return rows && rows[0] ? rows[0] : null;
    };
    let famille = await pickFamille();
    if (!famille) {
      await supabase.from('familles').insert({ parent_user_id: userData.user.id });
      famille = await pickFamille();
    }

    if (famille) {
      setFamilleId(famille.id);
      const { data: profilsData } = await supabase
        .from('profils_enfants')
        .select('*')
        .eq('famille_id', famille.id)
        .order('prenom');
      setProfils(profilsData ?? []);
    }
    loadingProfilsRef.current = false;
    setLoading(false);
  }, []);

  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', loadProfils);
    return unsubscribe;
  }, [navigation, loadProfils]);

  async function handleEditPhoto(profilId) {
    const choix = await choosePhotoSource();
    if (!choix) return;
    if (choix === '__AVATAR__') {
      setAvatarPickerFor(profilId);
      return;
    }
    // Une photo du telephone (galerie ou appareil photo) passe toujours par
    // le code parent avant d'etre enregistree - jamais accessible librement
    // a l'enfant, contrairement aux avatars du jeu.
    setPendingPhoto({ profilId, choix });
  }

  async function uploadPendingPhoto() {
    if (!pendingPhoto) return;
    const { profilId, choix } = pendingPhoto;
    setPendingPhoto(null);
    // On ajoute un suffixe different a chaque fois (au lieu d'un nom de
    // fichier toujours identique) pour eviter tout souci de remplacement
    // silencieux d'une photo par une autre.
    const { url, error } = await uploadFileToStorage('profil-photos', `${profilId}-${Date.now()}.jpg`, choix, 'image/jpeg');
    if (url) {
      await supabase.from('profils_enfants').update({ photo_url: url }).eq('id', profilId);
      await loadProfils();
    } else {
      Alert.alert('Photo non enregistrée', `La photo n'a pas pu être envoyée.${error ? ` (${error})` : ''} Vérifiez la connexion internet et réessayez.`);
    }
  }

  async function handlePickAvatar(profilId, emoji) {
    await supabase
      .from('profils_enfants')
      .update({ avatar_personnel: emoji, photo_url: null })
      .eq('id', profilId);
    loadProfils();
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.mossDeep} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.profileHero}>
        <BouncingWrap><Noisette size={54} /></BouncingWrap>
        <Text style={styles.title}>Qui joue aujourd'hui ?</Text>
      </View>

      <FlatList
        data={profils}
        keyExtractor={(p) => p.id}
        contentContainerStyle={{ paddingBottom: 24 }}
        renderItem={({ item }) => (
          <Pressable
            style={styles.card}
            onPress={() => navigation.navigate(
              item.avatar_securite ? 'SecurityAvatarCheck' : 'SecurityAvatarSetup',
              { profil: item }
            )}
          >
            <Pressable
              style={styles.avatarCircle}
              onPress={() => handleEditPhoto(item.id)}
            >
              {item.photo_url ? (
                <Image source={{ uri: item.photo_url }} style={styles.avatarPhoto} />
              ) : (
                <ProfilAvatarDisplay profil={item} size={48} style={styles.avatarEmoji} />
              )}
              <View style={styles.avatarEditBadge}>
                <Text style={{ fontSize: 10 }}>📷</Text>
              </View>
            </Pressable>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardName}>{item.prenom}</Text>
              <Text style={styles.cardSub}>
                {NIVEAU_CHOICES.find((n) => n.value === item.niveau_defaut)?.label ?? ''}
              </Text>
            </View>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
        )}
        ListEmptyComponent={
          <Text style={styles.emptyText}>
            Aucun profil pour l'instant — ajoutez le premier enfant ci-dessous.
          </Text>
        }
      />

      {familleId && (
        <Pressable
          style={styles.parentButtonInline}
          onPress={() => navigation.navigate('ReglagesParentaux', { familleId })}
        >
          <Text style={styles.parentButtonSmallText}>P</Text>
        </Pressable>
      )}

      <Pressable style={styles.addCard} onPress={() => setShowAddModal(true)}>
        <Text style={styles.addPlus}>＋</Text>
        <Text style={styles.addText}>Ajouter un profil</Text>
      </Pressable>

      <Text style={styles.versionTag}>v. {APP_BUILD_VERSION}</Text>

      <AddProfileModal
        visible={showAddModal}
        familleId={familleId}
        onClose={() => setShowAddModal(false)}
        onCreated={() => {
          setShowAddModal(false);
          loadProfils();
        }}
      />

      <AvatarPickerModal
        visible={avatarPickerFor != null}
        onClose={() => setAvatarPickerFor(null)}
        onPick={(emoji) => handlePickAvatar(avatarPickerFor, emoji)}
        profil={profils.find((p) => p.id === avatarPickerFor)}
      />

      <ParentGateModal
        visible={pendingPhoto != null}
        expectedPin={expectedPin}
        skipTimeStep
        onCancel={() => setPendingPhoto(null)}
        onSuccess={uploadPendingPhoto}
      />
    </View>
  );
}

function ParentGateModal({ visible, expectedPin, onSuccess, onCancel, skipTimeStep }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState(null);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [checkingHardware, setCheckingHardware] = useState(true);
  const [authenticating, setAuthenticating] = useState(false);
  const [step, setStep] = useState('auth'); // 'auth' -> 'temps'
  const [extraMinutes, setExtraMinutes] = useState(15);

  useEffect(() => {
    if (!visible) {
      setPin('');
      setError(null);
      setCheckingHardware(true);
      setStep('auth');
      setExtraMinutes(15);
      return;
    }
    (async () => {
      try {
        const hasHardware = await LocalAuthentication.hasHardwareAsync();
        const isEnrolled = await LocalAuthentication.isEnrolledAsync();
        setBiometricAvailable(hasHardware && isEnrolled);
      } catch (e) {
        setBiometricAvailable(false);
      }
      setCheckingHardware(false);
    })();
  }, [visible]);

  async function handleBiometric() {
    setError(null);
    setAuthenticating(true);
    try {
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: 'Confirme que tu es un parent',
        cancelLabel: 'Annuler',
        disableDeviceFallback: true, // jamais le schema/code de deverrouillage du telephone
      });
      if (result.success) {
        if (skipTimeStep) onSuccess();
        else setStep('temps');
      } else {
        setError("Empreinte non reconnue ou annulée. Réessaie, ou utilise le code.");
      }
    } catch (e) {
      setError("L'empreinte n'a pas fonctionné. Utilise le code.");
    }
    setAuthenticating(false);
  }

  function checkPin() {
    if (!expectedPin) {
      setError("Aucun code parent n'est configuré. Réglez-le depuis les réglages parentaux.");
      return;
    }
    if (pin === expectedPin) {
      if (skipTimeStep) onSuccess();
      else setStep('temps');
    } else {
      setError('Code incorrect.');
      setPin('');
    }
  }

  return (
    <Modal visible={visible} transparent animationType="fade">
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          {step === 'auth' && (
            <>
              <Text style={styles.modalTitle}>👪 Validation parent</Text>

              {checkingHardware ? (
                <ActivityIndicator size="large" color={colors.mossDeep} style={{ marginVertical: 12 }} />
              ) : (
                <>
                  {biometricAvailable && (
                    <Pressable
                      style={[styles.button, { marginBottom: 14, opacity: authenticating ? 0.6 : 1 }]}
                      onPress={handleBiometric}
                      disabled={authenticating}
                    >
                      <Text style={styles.buttonText}>
                        {authenticating ? 'Vérification…' : '👆 Valider avec empreinte / visage'}
                      </Text>
                    </Pressable>
                  )}

                  <Text style={{ marginBottom: 8, color: colors.ink }}>
                    {biometricAvailable ? 'Ou entre le code parent :' : 'Entre le code parent à 4 chiffres :'}
                  </Text>
                  <TextInput
                    style={styles.input}
                    placeholder="• • • •"
                    keyboardType="number-pad"
                    secureTextEntry
                    maxLength={4}
                    value={pin}
                    onChangeText={setPin}
                  />
                  {error && <Text style={{ color: colors.error, marginBottom: 8 }}>{error}</Text>}
                  <Pressable style={styles.button} onPress={checkPin}>
                    <Text style={styles.buttonText}>Valider avec le code</Text>
                  </Pressable>
                </>
              )}
              <Pressable onPress={onCancel}>
                <Text style={styles.cancelText}>Annuler</Text>
              </Pressable>
            </>
          )}

          {step === 'temps' && (
            <>
              <Text style={styles.modalTitle}>⏳ Combien de temps ?</Text>
              <Text style={{ marginBottom: 14, color: colors.ink, textAlign: 'center' }}>
                Ajoute du temps de jeu pour la suite de la journée.
              </Text>
              <View style={styles.gaugeRow}>
                <Pressable
                  style={styles.gaugeButton}
                  onPress={() => setExtraMinutes((m) => Math.max(5, m - 5))}
                >
                  <Text style={styles.gaugeButtonText}>−</Text>
                </Pressable>
                <View style={styles.gaugeTrack}>
                  <View
                    style={[
                      styles.gaugeFill,
                      { width: `${Math.min(100, (extraMinutes / 120) * 100)}%` },
                    ]}
                  />
                </View>
                <Pressable
                  style={styles.gaugeButton}
                  onPress={() => setExtraMinutes((m) => Math.min(120, m + 5))}
                >
                  <Text style={styles.gaugeButtonText}>+</Text>
                </Pressable>
              </View>
              <Text style={styles.gaugeValue}>{extraMinutes} minutes de plus</Text>

              <Pressable style={styles.button} onPress={() => onSuccess(extraMinutes)}>
                <Text style={styles.buttonText}>Ajouter ce temps</Text>
              </Pressable>
              <Pressable onPress={onCancel}>
                <Text style={styles.cancelText}>Annuler</Text>
              </Pressable>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

function AddProfileModal({ visible, familleId, onClose, onCreated }) {
  const [prenom, setPrenom] = useState('');
  const [niveau, setNiveau] = useState('gs');
  const [avatar, setAvatar] = useState(AVATAR_CHOICES[0]);
  const [photoUri, setPhotoUri] = useState(null);
  const [saving, setSaving] = useState(false);
  // 10 avatars de securite tires au hasard, proposes une seule fois a la
  // creation du profil - l'enfant choisit celui qu'il reconnaitra a chaque
  // lancement de l'app.
  const [securityChoices] = useState(() => shuffle(SECURITY_AVATARS).slice(0, 10));
  const [securityAvatar, setSecurityAvatar] = useState(null);

  async function handleChoosePhoto() {
    const choix = await choosePhotoSource();
    if (!choix) return;
    if (choix === '__AVATAR__') {
      setPhotoUri(null); // laisse la grille d'avatars juste en dessous decider
      return;
    }
    setPhotoUri(choix);
  }

  async function handleCreate() {
    if (!familleId || !prenom.trim() || !securityAvatar) return;
    setSaving(true);
    const { data: inserted, error: insertError } = await supabase
      .from('profils_enfants')
      .insert({
        famille_id: familleId,
        prenom: prenom.trim(),
        niveau_defaut: niveau,
        avatar_personnel: avatar,
        avatar_securite: securityAvatar,
        niveau_global: 0,
      })
      .select('id')
      .single();

    if (insertError || !inserted) {
      setSaving(false);
      Alert.alert('Profil non créé', `${insertError ? insertError.message : 'Erreur inconnue'}. Vérifiez la connexion et réessayez.`);
      return;
    }

    if (inserted && photoUri) {
      const { url, error } = await uploadFileToStorage(
        'profil-photos', `${inserted.id}-${Date.now()}.jpg`, photoUri, 'image/jpeg'
      );
      if (url) {
        await supabase.from('profils_enfants').update({ photo_url: url }).eq('id', inserted.id);
      } else {
        Alert.alert('Photo non enregistrée', `Le profil est bien créé, mais la photo n'a pas pu être envoyée.${error ? ` (${error})` : ''} Vous pourrez réessayer depuis l'écran des profils.`);
      }
    }

    setSaving(false);
    setPrenom('');
    setPhotoUri(null);
    setSecurityAvatar(null);
    onCreated();
  }

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>Nouveau profil</Text>

          <Pressable style={styles.photoPickerCircle} onPress={handleChoosePhoto}>
            {photoUri ? (
              <Image source={{ uri: photoUri }} style={styles.photoPickerImage} />
            ) : (
              <Text style={{ fontSize: 28 }}>📷</Text>
            )}
          </Pressable>
          <Text style={styles.photoPickerHint}>
            {photoUri ? 'Toucher pour changer la photo' : 'Photo (facultatif)'}
          </Text>

          <TextInput
            style={styles.input}
            placeholder="Prénom"
            value={prenom}
            onChangeText={setPrenom}
          />

          <Text style={styles.label}>Niveau scolaire</Text>
          <View style={styles.row}>
            {NIVEAU_CHOICES.map((n) => (
              <Pressable
                key={n.value}
                style={[styles.chip, niveau === n.value && styles.chipSelected]}
                onPress={() => setNiveau(n.value)}
              >
                <Text style={[styles.chipText, niveau === n.value && styles.chipTextSelected]}>
                  {n.label}
                </Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.label}>Avatar</Text>
          <View style={styles.avatarGrid}>
            {AVATAR_CHOICES.map((a) => (
              <Pressable
                key={a}
                style={[styles.avatarTile, avatar === a && styles.avatarTileSelected]}
                onPress={() => setAvatar(a)}
              >
                <Text style={{ fontSize: 22 }}>{a}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.label}>Avatar secret (pour se reconnaître à chaque lancement)</Text>
          <Text style={{ fontSize: 12, color: colors.ink, opacity: 0.6, marginBottom: 8 }}>
            L'enfant devra le retrouver à chaque ouverture de l'app.
          </Text>
          <View style={styles.avatarGrid}>
            {securityChoices.map((a) => (
              <Pressable
                key={a}
                style={[styles.avatarTile, securityAvatar === a && styles.avatarTileSelected]}
                onPress={() => setSecurityAvatar(a)}
              >
                <Text style={{ fontSize: 22 }}>{a}</Text>
              </Pressable>
            ))}
          </View>

          <Pressable
            style={[styles.button, { opacity: saving || !prenom.trim() || !securityAvatar ? 0.5 : 1 }]}
            onPress={handleCreate}
            disabled={saving || !prenom.trim() || !securityAvatar}
          >
            <Text style={styles.buttonText}>{saving ? 'Création…' : 'Créer le profil'}</Text>
          </Pressable>
          <Pressable onPress={onClose}>
            <Text style={styles.cancelText}>Annuler</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

// ============================================================
// Écran : Carte du monde (liste des mini-jeux)
// ============================================================
const GAME_ICONS = {
  pont_des_lettres: '🌉',
  sons_magiques: '🎵',
  pommes_de_luma: '🍎',
  memoire_etoiles: '⭐',
  coffre_souvenirs: '🧰',
  puzzle_moulin: '🧩',
  tri_village: '🗂️',
  empreintes_clairiere: '🐾',
  jeu_intrus: '🔍',
  cachettes_luma: '🗺️',
  balance_prairie: '⚖️',
  marche_village: '💰',
  monde_capitales: '🌍',
  frise_temps: '📜',
  corps_humain: '🫀',
  ronde_lucioles: '🎧',
  indices_jardin: '🕵️',
  labyrinthe_grotte: '🌀',
  chemin_dizaines: '🌾',
  barres_luma: '📏',
  boule_qui_roule: '🔵',
  mots_fleches: '📝',
  mot_mystere: '🔎',
  expedition_monde: '🧭',
  mahjong_savoirs: '🀄',
};
const GAME_SCREENS = {
  pont_des_lettres: 'PontDesLettres',
  sons_magiques: 'SonsMagiques',
  pommes_de_luma: 'PommesDeLuma',
  memoire_etoiles: 'MemoireEtoiles',
  coffre_souvenirs: 'CoffreSouvenirs',
  monde_capitales: 'MondeCapitales',
  jeu_intrus: 'JeuIntrus',
  empreintes_clairiere: 'EmpreintesClairiere',
  balance_prairie: 'BalancePrairie',
  marche_village: 'MarcheVillage',
  cachettes_luma: 'CachettesLuma',
  ronde_lucioles: 'RondeLucioles',
  tri_village: 'TriVillage',
  puzzle_moulin: 'PuzzleMoulin',
  frise_temps: 'FriseTemps',
  corps_humain: 'CorpsHumain',
  indices_jardin: 'IndicesJardin',
  labyrinthe_grotte: 'LabyrintheGrotte',
  chemin_dizaines: 'CheminDizaines',
  barres_luma: 'BarresLuma',
  boule_qui_roule: 'BouleQuiRoule',
  mots_fleches: 'MotsFleches',
  mot_mystere: 'MotMystere',
  expedition_monde: 'ExpeditionMonde',
  mahjong_savoirs: 'MahjongSavoirs',
};

// Plafond de progression (en "crans") pour chaque jeu — sert a afficher une
// jauge de 0 a 10 fidele a l'avancement reel de l'enfant sur CE jeu precis.
// Palette de couleurs pastel et petites variations de forme pour que les
// cartes de jeu, sous l'illustration du theme, soient plus vivantes qu'un
// simple bloc blanc repete - toujours assez clair pour garder le texte
// bien lisible.
const CARD_COLORS = ['#FFE0B2', '#B3E5FC', '#C8E6C9', '#F8BBD0', '#D1C4E9', '#FFF9C4', '#B2DFDB', '#FFCCBC'];
const CARD_SHAPES = [
  { borderRadius: 16 },
  { borderRadius: 30 },
  { borderTopLeftRadius: 30, borderTopRightRadius: 10, borderBottomLeftRadius: 10, borderBottomRightRadius: 30 },
  { borderTopLeftRadius: 10, borderTopRightRadius: 30, borderBottomLeftRadius: 30, borderBottomRightRadius: 10 },
];
function cardStyleForIndex(index) {
  return {
    backgroundColor: CARD_COLORS[index % CARD_COLORS.length],
    ...CARD_SHAPES[index % CARD_SHAPES.length],
  };
}

const GAME_MAX_RUNG_15 = new Set([
  // Tous les jeux ont desormais leur contenu jusqu'au CM2.
]);
function maxRungForGame(code) {
  return GAME_MAX_RUNG_15.has(code) ? rungFromGradeAndPalier('ce2', 3) : MAX_CONTENT_RUNG;
}

// Jauge de progression affichee sur chaque carte de jeu, pour que l'enfant
// (et le parent) voie ou il en est avant meme de cliquer - calculee par
// rapport au MAXIMUM ABSOLU du jeu (pas l'annee en cours), pour rester
// juste meme quand un enfant depasse largement sa classe grace au
// calibrage rapide. De petits traits marquent les frontieres entre
// classes (fin MS, fin GS, fin CP...), pour se reperer d'un coup d'oeil
// sur le niveau scolaire atteint, pas seulement un pourcentage abstrait.
const GAUGE_LARGEUR = 82;
const GAUGE_HAUTEUR = 7;
function ProgressionGauge({ rung, code }) {
  const maxAbsolu = maxRungForGame(code);
  const fraction = Math.max(0, Math.min(1, rung / Math.max(1, maxAbsolu)));
  // Frontieres de classe (fin de chaque niveau scolaire) a l'interieur de
  // la plage du jeu - jamais la toute derniere (c'est la fin de la jauge
  // elle-meme, pas la peine d'un trait dessus).
  const frontieres = GRADE_ORDER
    .map((_, i) => (i + 1) * 3)
    .filter((f) => f < maxAbsolu);

  return (
    <View style={{ width: GAUGE_LARGEUR, height: GAUGE_HAUTEUR, borderRadius: GAUGE_HAUTEUR / 2, backgroundColor: 'rgba(0,0,0,0.12)', marginTop: 3, marginBottom: 3, overflow: 'hidden' }}>
      <View style={{ width: `${fraction * 100}%`, height: '100%', backgroundColor: colors.mossDeep, borderRadius: GAUGE_HAUTEUR / 2 }} />
      {frontieres.map((f) => (
        <View
          key={f}
          style={{
            position: 'absolute', top: 0, bottom: 0, left: `${(f / maxAbsolu) * 100}%`,
            width: 1, backgroundColor: 'rgba(255,255,255,0.85)',
          }}
        />
      ))}
    </View>
  );
}

// ============================================================
// Les 7 continents — un univers thematique par competence, pour
// naviguer en 2 clics : continent, puis jeu (pays).
// ============================================================
const CONTINENTS = [
  {
    competence: 'lecture',
    zone: { left: 0.51, top: 0.55, width: 0.47, height: 0.21 },
    labelCourt: 'Lecture',
    paysSlotsFor: { 'pont_des_lettres': { top: '58%', left: '30%' }, 'sons_magiques': { top: '58%', left: '70%' }, 'mahjong_savoirs': { top: '82%', left: '30%' } },
    paysVides: [{ top: '82%', left: '70%' }],
    blobStyle: { borderTopLeftRadius: 120, borderTopRightRadius: 60, borderBottomLeftRadius: 40, borderBottomRightRadius: 140 }, rot: -3,
    nom: 'La Clairière des Histoires',
    emoji: '🏞️',
    bg: '#E4F3DA',
    bgVif: '#BFE3A8',
    decor: [
      { emoji: '🦋', top: 190, left: '15%', duration: 3600, vertical: true },
      { emoji: '🦋', top: 210, left: '65%', duration: 3200, delay: 400, vertical: true },
      { emoji: '🐝', top: 130, left: '25%', duration: 2600 },
      { emoji: '🌸', top: 150, left: '75%', duration: 5000, vertical: true },
      { emoji: '🍃', top: 170, left: '45%', duration: 5000 },
    ],
  },
  {
    competence: 'maths',
    zone: { left: 0.51, top: 0.29, width: 0.47, height: 0.21 },
    labelCourt: 'Maths',
    paysSlotsFor: { 'pommes_de_luma': { top: '45%', left: '17%' }, 'balance_prairie': { top: '45%', left: '83%' }, 'marche_village': { top: '75%', left: '17%' }, 'cachettes_luma': { top: '75%', left: '83%' }, 'barres_luma': { top: '90%', left: '50%' } },
    paysVides: [],
    blobStyle: { borderTopLeftRadius: 20, borderTopRightRadius: 110, borderBottomLeftRadius: 130, borderBottomRightRadius: 30 }, rot: 2,
    nom: 'Le Bois des Nombres',
    emoji: '🌲',
    bg: '#E8DCC8',
    bgVif: '#C9A876',
    decor: [
      { emoji: '🐿️', top: 140, left: '20%', duration: 3400 },
      { emoji: '🍂', top: 170, left: '65%', duration: 5200, vertical: true },
      { emoji: '🦔', top: 215, left: '45%', duration: 3800 },
      { emoji: '🌰', top: 155, left: '30%', duration: 4400, vertical: true },
    ],
  },
  {
    competence: 'logique',
    zone: { left: 0.02, top: 0.55, width: 0.47, height: 0.21 },
    labelCourt: 'Logique',
    paysSlotsFor: { 'jeu_intrus': { top: '52%', left: '17%' }, 'empreintes_clairiere': { top: '52%', left: '83%' }, 'puzzle_moulin': { top: '73%', left: '17%' }, 'tri_village': { top: '73%', left: '83%' }, 'labyrinthe_grotte': { top: '83%', left: '50%' } },
    paysVides: [],
    blobStyle: { borderTopLeftRadius: 90, borderTopRightRadius: 20, borderBottomLeftRadius: 100, borderBottomRightRadius: 90 }, rot: -5,
    nom: 'La Grotte des Énigmes',
    emoji: '🌲',
    bg: '#DCD3E8',
    bgVif: '#A896C4',
    decor: [
      { emoji: '💎', top: 140, left: '50%', duration: 4200, vertical: true },
      { emoji: '💎', top: 195, left: '20%', duration: 4600, vertical: true },
      { emoji: '🦇', top: 130, left: '70%', duration: 2600 },
      { emoji: '🕷️', top: 220, left: '40%', duration: 3600, vertical: true },
    ],
  },
  {
    competence: 'memoire',
    zone: { left: 0.51, top: 0.03, width: 0.47, height: 0.21 },
    labelCourt: 'Mémoire',
    paysSlotsFor: { 'memoire_etoiles': { top: '72%', left: '25%' }, 'coffre_souvenirs': { top: '72%', left: '75%' }, 'ronde_lucioles': { top: '83%', left: '50%' } },
    paysVides: [{ top: '18%', left: '80%' }],
    blobStyle: { borderTopLeftRadius: 100, borderTopRightRadius: 100, borderBottomLeftRadius: 20, borderBottomRightRadius: 20 }, rot: 4,
    nom: 'La Cabane aux Souvenirs',
    emoji: '🏡',
    bg: '#F5E1C8',
    bgVif: '#E0B888',
    decor: [
      { emoji: '🕯️', top: 130, left: '20%', duration: 2200, vertical: true },
      { emoji: '📖', top: 120, left: '60%', duration: 4600 },
      { emoji: '🧸', top: 215, left: '35%', duration: 3800 },
      { emoji: '🫙', top: 155, left: '80%', duration: 5200, vertical: true },
    ],
  },
  {
    competence: 'geographie',
    zone: { left: 0.02, top: 0.03, width: 0.47, height: 0.21 },
    labelCourt: 'Géographie',
    paysSlotsFor: { 'monde_capitales': { top: '55%', left: '50%' }, 'expedition_monde': { top: '40%', left: '25%' } },
    paysVides: [{ top: '78%', left: '65%' }, { top: '68%', left: '20%' }],
    blobStyle: { borderTopLeftRadius: 110, borderTopRightRadius: 130, borderBottomLeftRadius: 110, borderBottomRightRadius: 90 }, rot: -2,
    nom: 'La Rivière du Monde',
    emoji: '🌊',
    bg: '#DFF1FB',
    bgVif: '#A6D9F2',
    decor: [
      { emoji: '🐟', top: 145, left: '55%', duration: 3200 },
      { emoji: '🐸', top: 200, left: '20%', duration: 3400, vertical: true },
      { emoji: '🦆', top: 210, left: '70%', duration: 3800 },
      { emoji: '💧', top: 160, left: '15%', duration: 2400, vertical: true },
    ],
  },
  {
    competence: 'histoire',
    zone: { left: 0.15, top: 0.80, width: 0.70, height: 0.19 },
    labelCourt: 'Histoire',
    paysSlotsFor: { 'frise_temps': { top: '66%', left: '78%' } },
    paysVides: [],
    blobStyle: { borderTopLeftRadius: 40, borderTopRightRadius: 140, borderBottomLeftRadius: 120, borderBottomRightRadius: 30 }, rot: 3,
    nom: 'Le Vieux Chêne du Temps',
    emoji: '🌳',
    bg: '#F0DFC0',
    bgVif: '#D4A868',
    decor: [
      { emoji: '🍁', top: 65, left: '75%', duration: 5200, vertical: true },
      { emoji: '🐿️', top: 95, left: '25%', duration: 3600 },
      { emoji: '🍂', top: 100, left: '55%', duration: 4600, vertical: true },
      { emoji: '🪱', top: 85, left: '10%', duration: 3200 },
    ],
  },
  {
    competence: 'sciences',
    zone: { left: 0.02, top: 0.29, width: 0.47, height: 0.21 },
    labelCourt: 'Sciences',
    paysSlotsFor: { 'corps_humain': { top: '58%', left: '35%' } },
    paysVides: [{ top: '74%', left: '50%' }, { top: '25%', left: '22%' }, { top: '25%', left: '75%' }],
    blobStyle: { borderTopLeftRadius: 130, borderTopRightRadius: 30, borderBottomLeftRadius: 30, borderBottomRightRadius: 120 }, rot: -4,
    nom: 'Le Jardin Vivant',
    emoji: '🌿',
    bg: '#E6F3DE',
    bgVif: '#B4DE9B',
    decor: [
      { emoji: '🐞', top: 140, left: '70%', duration: 3400 },
      { emoji: '🦋', top: 220, left: '30%', duration: 3600, vertical: true },
      { emoji: '🌻', top: 205, left: '55%', duration: 4800, vertical: true },
      { emoji: '🐝', top: 160, left: '20%', duration: 2600 },
    ],
  },
];

function continentFor(competence) {
  return CONTINENTS.find((c) => c.competence === competence) ?? CONTINENTS[0];
}

// Retrouve la couleur de fond du sentier auquel appartient un jeu, pour
// que l'interieur du jeu garde la meme ambiance que la carte plutot qu'un
// fond neutre identique partout.
function themeBgForGame(jeuCode) {
  const continent = CONTINENTS.find((c) => Object.keys(c.paysSlotsFor).includes(jeuCode));
  return continent?.bg ?? colors.cream;
}

// Temps supplementaire accorde par un parent (via l'empreinte/le code) —
// partage entre la carte principale et l'interieur des continents, pour
// qu'un deblocage fait sur l'un ne soit jamais ignore par l'autre.
const ExtraTimeContext = createContext({ extraMinutesGranted: 0, grantExtraMinutes: () => {} });

function ExtraTimeProvider({ children }) {
  const [extraMinutesGranted, setExtraMinutesGranted] = useState(0);
  const grantExtraMinutes = useCallback((minutes) => {
    setExtraMinutesGranted((m) => m + minutes);
  }, []);
  return (
    <ExtraTimeContext.Provider value={{ extraMinutesGranted, grantExtraMinutes }}>
      {children}
    </ExtraTimeContext.Provider>
  );
}

// Signal ponctuel (pas un etat React) pour prevenir la carte qu'une belle
// performance vient d'avoir lieu, quel que soit le nombre d'ecrans traverses
// pour y revenir (jeu -> sentier -> carte).
let pendingCelebration = null;

// Fenetre compacte : identite du profil (nom, niveau), ouverte en touchant
// son avatar sur la carte.
function AvatarInfoModal({ visible, profil, onClose, onOpenRecompenses }) {
  if (!profil) return null;
  return (
    <Modal visible={visible} animationType="fade" transparent>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          {profil.photo_url ? (
            <Image source={{ uri: profil.photo_url }} style={styles.avatarInfoPhoto} />
          ) : (
            <ProfilAvatarDisplay profil={profil} size={48} />
          )}
          <Text style={[styles.modalTitle, { textAlign: 'center', marginTop: 8 }]}>{profil.prenom}</Text>
          <Text style={{ textAlign: 'center', color: colors.ink, opacity: 0.7, marginBottom: 16 }}>
            Niveau {profil.niveau_global ?? 0} · {avatarLabelFor(profil.niveau_global ?? 0)}
          </Text>
          <Pressable style={[styles.button, { backgroundColor: colors.sand, marginBottom: 10 }]} onPress={onOpenRecompenses}>
            <Text style={[styles.buttonText, { color: colors.ink }]}>🎁 Voir mes récompenses</Text>
          </Pressable>
          <Pressable style={styles.button} onPress={onClose}>
            <Text style={styles.buttonText}>Fermer</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

// Fenetre compacte : la galerie des badges deja gagnes (coccinelle, papillon...),
// chacun avec son petit fait amusant, reecoutable a la demande.
function RecompensesEarnedModal({ visible, profil, onClose }) {
  const [fiches, setFiches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null);

  useEffect(() => {
    if (!visible) setSelected(null); // on repart de la liste a chaque nouvelle ouverture
  }, [visible]);

  useEffect(() => {
    if (!visible || !profil) return;
    (async () => {
      setLoading(true);
      const rank = avatarRankFor(profil.niveau_global ?? 0);
      const codes = AVATAR_CHAIN.slice(0, rank).map((a) => a.code);
      const { data } = await supabase.from('fiches_animaux').select('*').in('code', codes);
      const parFiche = Object.fromEntries((data ?? []).map((f) => [f.code, f]));
      const liste = AVATAR_CHAIN.slice(0, rank).map((a) => ({ ...a, fiche: parFiche[a.code] }));
      setFiches(liste.reverse()); // le plus recent en premier
      setLoading(false);
    })();
  }, [visible, profil]);

  if (selected) {
    const histoire = phraseHistoireAnimal(selected.fiche);
    return (
      <Modal visible={visible} animationType="fade" transparent>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { alignItems: 'center' }]}>
            <Image source={AVATAR_IMAGES[selected.code]} style={styles.recompenseDetailPhoto} resizeMode="cover" />
            <Text style={[styles.modalTitle, { marginTop: 12 }]}>{selected.name}</Text>
            {histoire ? (
              <Text style={{ color: colors.ink, textAlign: 'center', marginTop: 6, marginBottom: 14 }}>
                {histoire}
              </Text>
            ) : null}
            <Pressable
              style={styles.listenButton}
              onPress={() => speakSmart(histoire ? `${selected.name}. ${histoire}` : selected.name)}
            >
              <Text style={styles.listenText}>🎤 Écouter</Text>
            </Pressable>
            <Pressable style={[styles.button, { marginTop: 14, alignSelf: 'stretch' }]} onPress={() => setSelected(null)}>
              <Text style={styles.buttonText}>‹ Retour à mes récompenses</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    );
  }

  return (
    <Modal visible={visible} animationType="fade" transparent>
      <View style={styles.modalBackdrop}>
        <View style={[styles.modalCard, { maxHeight: '80%' }]}>
          <Text style={styles.modalTitle}>🎁 Tes récompenses</Text>
          {loading ? (
            <ActivityIndicator color={colors.mossDeep} />
          ) : fiches.length === 0 ? (
            <Text style={{ color: colors.ink, opacity: 0.6, marginBottom: 16 }}>
              Pas encore de récompense, continue à jouer !
            </Text>
          ) : (
            <ScrollView style={{ maxHeight: 380 }}>
              {fiches.map((a) => {
                const histoireA = phraseHistoireAnimal(a.fiche);
                return (
                  <Pressable key={a.code} style={styles.recompenseRow} onPress={() => setSelected(a)}>
                    <Image source={AVATAR_IMAGES[a.code]} style={styles.recompensePhoto} resizeMode="cover" />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.recompenseNom}>{a.name}</Text>
                      {histoireA ? (
                        <Text style={styles.recompenseFait} numberOfLines={3}>{histoireA}</Text>
                      ) : null}
                    </View>
                    {histoireA ? (
                      <Pressable onPress={() => speakSmart(`${a.name}. ${histoireA}`)}>
                        <Text style={{ fontSize: 20 }}>🎤</Text>
                      </Pressable>
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          )}
          <Pressable style={[styles.button, { marginTop: 12 }]} onPress={onClose}>
            <Text style={styles.buttonText}>Fermer</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}



// ============================================================
// Fenêtre "Ma progression" (icône enfant) - retour de Thierry : les
// enfants zappent les jeux qui les interessent le moins, il faut des
// reperes SIMPLES (pas de chiffres bruts) qui montrent ou avancer, avec
// une recommandation vocale.
function couleurNiveau(niveau) {
  if (niveau <= 5) return { emoji: '🔴', couleur: '#E5484D' };
  if (niveau <= 14) return { emoji: '🟡', couleur: '#F5A623' };
  return { emoji: '🟢', couleur: '#3C9A5F' };
}

function MaProgressionModal({ visible, profil, miniJeux, onClose, onSelectGame }) {
  const [chargement, setChargement] = useState(true);
  const [lignes, setLignes] = useState([]);

  useEffect(() => {
    if (!visible) return;
    (async () => {
      setChargement(true);
      const [{ data: progressions }, { data: debloques }] = await Promise.all([
        supabase.from('progression').select('mini_jeu_id, palier_actuel').eq('profil_id', profil.id),
        supabase.from('bonus_debloques').select('zone_competence').eq('profil_id', profil.id),
      ]);
      const progParId = Object.fromEntries((progressions ?? []).map((p) => [p.mini_jeu_id, p.palier_actuel]));
      const zonesDebloquees = new Set((debloques ?? []).map((d) => d.zone_competence));

      const items = miniJeux
        .filter((j) => !j.est_bonus || zonesDebloquees.has(j.competence))
        .map((j) => ({
          code: j.code,
          nom: j.nom,
          niveau: progParId[j.id] ?? 1,
        }))
        .sort((a, b) => a.niveau - b.niveau);

      setLignes(items);
      setChargement(false);
    })();
  }, [visible, profil.id]);

  function lireConseil() {
    if (lignes.length === 0) return;
    const pire = lignes[0];
    const nomEnfant = speechFriendlyName(profil.prenom);
    const message = lignes.length > 1 && lignes[0].niveau === lignes[1].niveau
      ? `${nomEnfant}, essaie ${pire.nom} aujourd'hui, tu peux encore beaucoup y progresser !`
      : `${nomEnfant}, tu es très fort dans plusieurs jeux ! Essaie ${pire.nom}, c'est celui où tu as le plus de progrès à faire.`;
    speakSmart(message);
  }

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={styles.modalBackdrop}>
        <View style={[styles.modalCard, { maxHeight: '80%' }]}>
          <Text style={styles.modalTitle}>🧭 Ma progression</Text>
          <Pressable style={styles.listenButton} onPress={lireConseil}>
            <Text style={styles.listenText}>🎤 Quel jeu essayer ?</Text>
          </Pressable>

          {chargement ? (
            <ActivityIndicator size="large" color={colors.mossDeep} style={{ marginTop: 20 }} />
          ) : (
            <ScrollView style={{ marginTop: 12 }}>
              {lignes.map((l, i) => {
                const { emoji, couleur } = couleurNiveau(l.niveau);
                const estLePire = i === 0;
                return (
                  <Pressable
                    key={l.code}
                    onPress={() => onSelectGame?.(l.code)}
                    style={{
                      flexDirection: 'row', alignItems: 'center', gap: 10,
                      paddingVertical: 8, paddingHorizontal: 10, borderRadius: 12, marginBottom: 6,
                      backgroundColor: estLePire ? colors.gold + '33' : 'transparent',
                      borderWidth: estLePire ? 2 : 0, borderColor: colors.gold,
                    }}
                  >
                    <Text style={{ fontSize: 20 }}>{emoji}</Text>
                    <Text style={{ flex: 1, fontWeight: '700', color: colors.ink }} numberOfLines={1}>
                      {l.nom}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 1 }}>
                      {Array.from({ length: 21 }).map((_, seg) => (
                        <View
                          key={seg}
                          style={{
                            width: 3, height: 14, borderRadius: 1,
                            backgroundColor: seg < l.niveau ? couleur : 'rgba(0,0,0,0.1)',
                          }}
                        />
                      ))}
                    </View>
                    {estLePire && <Text style={{ fontSize: 16 }}>👉</Text>}
                    <Text style={{ fontSize: 16, color: colors.ink, opacity: 0.5 }}>›</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}

          <Pressable style={[styles.button, { marginTop: 14 }]} onPress={onClose}>
            <Text style={styles.buttonText}>Fermer</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

function WorldMapScreen({ route, navigation }) {
  const [profil, setProfil] = useState(route.params.profil);
  const [celebration, setCelebration] = useState(null);
  const [showAvatarInfo, setShowAvatarInfo] = useState(false);
  const [showRecompensesModal, setShowRecompensesModal] = useState(false);
  const [showProgressionModal, setShowProgressionModal] = useState(false);
  const [miniJeux, setMiniJeux] = useState([]);
  const [loading, setLoading] = useState(true);
  // Minutes offertes en plus par un parent : partagees via le contexte pour
  // rester valables sur tous les ecrans (carte comme continents).
  const { extraMinutesGranted, grantExtraMinutes } = useContext(ExtraTimeContext);
  const [showGate, setShowGate] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const { totalAllowed, baseRemaining, expectedPin } = useTimeBudget(profil, reloadKey);
  const remainingSeconds = useLiveCountdown(baseRemaining);
  const effectiveRemaining = baseRemaining != null ? remainingSeconds + extraMinutesGranted * 60 : null;
  const effectiveTotal = totalAllowed != null ? totalAllowed + extraMinutesGranted * 60 : null;

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from('mini_jeux').select('*').order('competence');
      setMiniJeux(data ?? []);
      setLoading(false);
    })();
  }, []);

  // Rafraîchit le niveau/avatar et le budget de temps a chaque retour sur cet ecran.
  // Le temps supplementaire accorde par un parent n'est PAS reinitialise ici :
  // il doit rester valable pour le reste de la journee.
  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', async () => {
      // Charge la musique choisie par le parent (ou celle par defaut).
      getParametresParentaux(route.params.profil.famille_id).then((p) => {
        startBgMusic(p?.musique_ambiance);
      });
      const { data } = await supabase
        .from('profils_enfants')
        .select('*')
        .eq('id', route.params.profil.id)
        .maybeSingle();
      if (data) setProfil(data);
      setReloadKey((k) => k + 1);

      // Noisette ne felicite l'enfant QUE s'il vient de bien reussir - jamais
      // affichee en permanence, et toujours avec l'audio (l'enfant ne lit pas).
      if (pendingCelebration) {
        const message = pendingCelebration;
        pendingCelebration = null;
        setCelebration(message);
        speakSmart(message);
        setTimeout(() => setCelebration(null), 5000);
      }
    });
    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation]);

  const limitReached = effectiveRemaining != null && effectiveRemaining <= 0;

  function handleContinentPress(competence) {
    // Se promener sur la carte est toujours libre : seule l'entree dans un
    // jeu consomme du temps, et c'est verifie a l'interieur du continent.
    navigation.navigate('Continent', { profil, competence });
  }

  // Navigation directe vers un jeu depuis "Ma progression" - meme controle
  // de limite de temps que handleGamePress (definie dans SentierScreen,
  // donc pas accessible ici : WorldMapScreen a besoin de sa propre copie).
  function handleGamePressDepuisProgression(targetScreen) {
    if (!targetScreen) return;
    if (limitReached) {
      setShowGate(true);
      return;
    }
    navigation.navigate(targetScreen, { profil });
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.mossDeep} />
      </View>
    );
  }

  const continentsAvecJeux = CONTINENTS.map((c) => ({
    ...c,
    jeux: miniJeux.filter((j) => j.competence === c.competence),
  })).filter((c) => c.jeux.length > 0);

  return (
    <ScrollView contentContainerStyle={styles.scrollContainer}>
      <View style={styles.mapTopRow}>
        <Pressable onPress={() => navigation.goBack()}>
          <Text style={styles.back}>‹</Text>
        </Pressable>
        <Pressable onPress={() => setShowAvatarInfo(true)}>
          {profil.photo_url ? (
            <Image source={{ uri: profil.photo_url }} style={styles.mapAvatarPhoto} />
          ) : (
            <ProfilAvatarDisplay profil={profil} size={34} />
          )}
        </Pressable>
        <Pressable onPress={() => setShowRecompensesModal(true)}>
          <Text style={{ fontSize: 30 }}>🎁</Text>
        </Pressable>
        <Pressable onPress={() => setShowProgressionModal(true)}>
          <Text style={{ fontSize: 30 }}>🧭</Text>
        </Pressable>
        {totalAllowed != null && (
          <TimeGaugeBar remainingSeconds={effectiveRemaining} totalSeconds={effectiveTotal} compact />
        )}
      </View>

      {celebration && (
        <PopIn style={styles.celebrationBanner}>
          <BouncingWrap><Noisette size={44} /></BouncingWrap>
          <Text style={styles.celebrationText}>{celebration}</Text>
        </PopIn>
      )}

      {limitReached && (
        <View style={styles.blockedBanner}>
          <Noisette size={40} />
          <View style={{ flex: 1 }}>
            <Text style={styles.blockedText}>
              Tu as bien joué aujourd'hui ! Reviens demain pour continuer l'aventure.
            </Text>
            <Pressable onPress={() => setShowGate(true)}>
              <Text style={styles.blockedLink}>Demander à un parent de débloquer</Text>
            </Pressable>
          </View>
        </View>
      )}

      <View style={styles.campagneMapBleed}>
        <View style={styles.campagneMapBox}>
          <View style={styles.campagneMapInner}>
            <Image source={CAMPAGNE_MAP_IMAGE} style={styles.campagneMapImage} resizeMode="cover" />
            {continentsAvecJeux.map((item) => (
              <Pressable
                key={item.competence}
                style={{
                  position: 'absolute',
                  left: `${item.zone.left * 100}%`,
                  top: `${item.zone.top * 100}%`,
                  width: `${item.zone.width * 100}%`,
                  height: `${item.zone.height * 100}%`,
                }}
                onPress={() => handleContinentPress(item.competence)}
              />
            ))}
          </View>
        </View>
      </View>
      <Text style={styles.mapCredit}>Carte : créée pour Kid Crack</Text>

      <ParentGateModal
        visible={showGate}
        expectedPin={expectedPin}
        onCancel={() => setShowGate(false)}
        onSuccess={(extraMinutes) => {
          setShowGate(false);
          grantExtraMinutes(extraMinutes);
        }}
      />

      <AvatarInfoModal
        visible={showAvatarInfo}
        profil={profil}
        onOpenRecompenses={() => {
          setShowAvatarInfo(false);
          setShowRecompensesModal(true);
        }}
        onClose={() => setShowAvatarInfo(false)}
      />
      <RecompensesEarnedModal
        visible={showRecompensesModal}
        profil={profil}
        onClose={() => setShowRecompensesModal(false)}
      />
      <MaProgressionModal
        visible={showProgressionModal}
        profil={profil}
        miniJeux={miniJeux}
        onClose={() => setShowProgressionModal(false)}
        onSelectGame={(code) => {
          setShowProgressionModal(false);
          // Petit delai avant de naviguer : fermer une Modal native et
          // changer d'ecran au meme instant fait planter l'app sur Android
          // (conflit entre l'animation de fermeture et la navigation).
          setTimeout(() => handleGamePressDepuisProgression(GAME_SCREENS[code]), 150);
        }}
      />
    </ScrollView>
  );
}

// ============================================================
// Écran : intérieur d'un sentier — univers thematique anime,
// avec les jeux de cette competence a explorer.
// ============================================================
// Calcule comment agrandir une zone precise de l'image de la carte pour
// donner l'impression de zoomer sur un sentier.
// Recadre toujours en format 9/16 (portrait, comme l'ecran du telephone),
// en gardant la hauteur de zone deja calee (sans risque de deborder sur le
// sentier voisin) et en centrant la largeur sur le centre de la zone.
// Recadre en 9/16 en gardant TOUTE la largeur de la zone (pour eviter un
// zoom trop serre et flou), et en etendant la hauteur autour du centre de
// la zone pour remplir le cadre - quitte a deborder un peu sur le sentier
// voisin, sans jamais sortir des bords de l'image elle-meme.
// Variante a hauteur FIXE (independante de zone.height) : l'illustration
// du theme occupe toujours la meme proportion d'ecran quel que soit le
// nombre de jeux de la zone (les jeux ne sont plus poses sur l'image).
// Le cadrage reste centre sur le meme point que la zone d'origine.
function computeZoomStyleFixed(zone, containerWidth, containerHeight) {
  const imageWidth = containerWidth / zone.width;
  const imageHeight = imageWidth / CAMPAGNE_MAP_ASPECT;
  const centerFraction = zone.top + zone.height / 2;
  const visibleFraction = containerHeight / imageHeight;
  const topFraction = centerFraction - visibleFraction / 2;
  const imageLeft = -zone.left * imageWidth;
  const imageTop = -topFraction * imageHeight;
  return { imageWidth, imageHeight, imageLeft, imageTop };
}

// Quelques formes differentes pour les jeux poses sur la carte, afin
// qu'ils ne soient jamais tous identiques - le fond reste toujours blanc
// pour rester facilement reconnaissable.
const MARKER_SHAPES = [
  { borderRadius: 14 }, // arrondi classique
  { borderRadius: 46 }, // tres arrondi, presque une bulle
  { borderTopLeftRadius: 32, borderTopRightRadius: 8, borderBottomLeftRadius: 8, borderBottomRightRadius: 32 },
  { borderTopLeftRadius: 8, borderTopRightRadius: 32, borderBottomLeftRadius: 32, borderBottomRightRadius: 8 },
  { borderRadius: 6 }, // presque carre
];

function SentierScreen({ route, navigation }) {
  const { profil, competence } = route.params;
  const continent = continentFor(competence);
  const { width: screenWidth } = useWindowDimensions();
  const containerWidth = screenWidth - 36;
  const imageContainerHeight = containerWidth * 0.95;
  const zoom = computeZoomStyleFixed(continent.zone, containerWidth, imageContainerHeight);
  const [miniJeux, setMiniJeux] = useState([]);
  const [niveauxParJeu, setNiveauxParJeu] = useState({}); // mini_jeu_id -> cran actuel
  const [bonusJeu, setBonusJeu] = useState(null);
  const [bonusDebloque, setBonusDebloque] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showGate, setShowGate] = useState(false);
  const { extraMinutesGranted, grantExtraMinutes } = useContext(ExtraTimeContext);

  const { totalAllowed, baseRemaining, expectedPin } = useTimeBudget(profil);
  const remainingSeconds = useLiveCountdown(baseRemaining);
  const effectiveRemaining = baseRemaining != null ? remainingSeconds + extraMinutesGranted * 60 : null;
  const limitReached = effectiveRemaining != null && effectiveRemaining <= 0;

  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', () => {
      getParametresParentaux(profil.famille_id).then((p) => {
        startBgMusic(p?.musique_ambiance);
      });
    });
    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation]);

  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from('mini_jeux')
        .select('*')
        .eq('competence', competence)
        .eq('est_bonus', false)
        .order('nom');
      setMiniJeux(data ?? []);

      // Recupere le cran actuel de l'enfant sur chacun de ces jeux, pour
      // afficher une petite etiquette de niveau (ex: "A-2") sur la carte.
      const ids = (data ?? []).map((j) => j.id);
      if (ids.length > 0) {
        const { data: progRows } = await supabase
          .from('progression')
          .select('mini_jeu_id, palier_actuel')
          .eq('profil_id', profil.id)
          .in('mini_jeu_id', ids);
        const map = {};
        (progRows ?? []).forEach((r) => { map[r.mini_jeu_id] = r.palier_actuel; });
        setNiveauxParJeu(map);
      }

      // Jeu bonus de la zone (s'il en existe un) : visible (verrouille) a
      // partir de 60% de progression sur les jeux de la zone, debloque a 80%.
      const { data: bonus } = await supabase
        .from('mini_jeux')
        .select('*')
        .eq('competence', competence)
        .eq('est_bonus', true)
        .maybeSingle();
      if (bonus) {
        const { data: debloque } = await supabase
          .from('bonus_debloques')
          .select('zone_competence')
          .eq('profil_id', profil.id)
          .eq('zone_competence', competence)
          .maybeSingle();
        if (debloque) {
          setBonusJeu(bonus);
          setBonusDebloque(true);
        } else {
          const percent = await computeZoneProgressPercent(profil.id, competence, profil.niveau_defaut);
          if (percent >= 0.6) {
            setBonusJeu(bonus);
            setBonusDebloque(false);
          }
        }
      }

      setLoading(false);
    })();
  }, [competence]);

  function handleGamePress(targetScreen) {
    if (!targetScreen) return;
    if (limitReached) {
      setShowGate(true);
      return;
    }
    navigation.navigate(targetScreen, { profil });
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.mossDeep} />
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={[styles.container, { backgroundColor: continent.bg }]}>
      <Pressable onPress={() => navigation.goBack()}>
        <Text style={styles.back}>‹</Text>
      </Pressable>

      <View style={styles.continentTitleRow}>
        <Text style={styles.continentPageTitle}>{continent.emoji} {continent.nom}</Text>
        <Pressable
          style={styles.continentTitleListenBtn}
          onPress={() => speakSmart(continent.nom)}
          hitSlop={8}
        >
          <Text style={{ fontSize: 11 }}>🎤</Text>
        </Pressable>
      </View>

      {/* Illustration du theme seule, sans jeux dessus - hauteur fixe,
          environ 38% de la largeur d'ecran pour rester dans l'esprit
          "un tiers a la moitie de l'ecran" quel que soit le nombre de jeux. */}
      <View style={[styles.continentBlob, { width: containerWidth, height: imageContainerHeight }]}>
        <Image
          source={CAMPAGNE_MAP_IMAGE}
          style={{
            position: 'absolute',
            width: zoom.imageWidth,
            height: zoom.imageHeight,
            left: zoom.imageLeft,
            top: zoom.imageTop,
          }}
        />
        {continent.decor.map((d, i) => (
          <DriftingDecor key={`decor-${i}`} {...d} size={(d.size ?? 22) + 6} />
        ))}
      </View>

      {/* Grille des jeux, en dessous de l'image - autant de cartes que
          necessaire, l'ecran defile normalement s'il y en a beaucoup. */}
      <View style={styles.gameGrid}>
        {miniJeux.map((item, index) => {
          const targetScreen = GAME_SCREENS[item.code];
          const locked = limitReached && !!targetScreen;
          return (
            <Pressable
              key={item.id}
              style={[styles.gridCard, cardStyleForIndex(index), locked && styles.paysMarkerLocked]}
              disabled={!targetScreen}
              onPress={() => handleGamePress(targetScreen)}
            >
              <View style={styles.paysMarkerTopRow}>
                <Text style={styles.paysMarkerIcon}>{GAME_ICONS[item.code] ?? '🎲'}</Text>
                {niveauxParJeu[item.id] != null && (
                  <View style={styles.paysMarkerNiveauBadge}>
                    <Text style={styles.paysMarkerNiveauText}>{letterCranFromRung(niveauxParJeu[item.id])}</Text>
                  </View>
                )}
              </View>
              <Text style={styles.paysMarkerText} numberOfLines={3}>
                {item.nom}
              </Text>
              {niveauxParJeu[item.id] != null && (
                <ProgressionGauge rung={niveauxParJeu[item.id]} code={item.code} />
              )}
              <Pressable
                style={styles.paysMarkerListenBtn}
                onPress={() => speakSmart(item.nom)}
                hitSlop={8}
              >
                <Text style={{ fontSize: 11 }}>🎤</Text>
              </Pressable>
              {(!targetScreen || locked) && <Text style={styles.paysMarkerLock}>🔒</Text>}
            </Pressable>
          );
        })}

        {bonusJeu && (() => {
          const targetScreen = GAME_SCREENS[bonusJeu.code];
          const locked = !bonusDebloque || (limitReached && bonusDebloque);
          const explicationVerrouille = "C'est un jeu secret ! Continue à bien jouer aux autres jeux de cette carte pour le débloquer bientôt.";
          function onPressCarte() {
            if (bonusDebloque) {
              handleGamePress(targetScreen);
            } else {
              speakSmart(explicationVerrouille);
            }
          }
          return (
            <Pressable
              style={[styles.gridCard, cardStyleForIndex(miniJeux.length), { borderColor: '#F5C542', borderWidth: bonusDebloque ? 2 : 1 }, locked && bonusDebloque && styles.paysMarkerLocked]}
              onPress={onPressCarte}
            >
              <View style={styles.paysMarkerTopRow}>
                <Text style={styles.paysMarkerIcon}>{bonusDebloque ? (GAME_ICONS[bonusJeu.code] ?? '🎁') : '🔒'}</Text>
              </View>
              <Text style={styles.paysMarkerText} numberOfLines={3}>
                {bonusDebloque ? bonusJeu.nom : 'Jeu secret'}
              </Text>
              <Pressable
                style={styles.paysMarkerListenBtn}
                onPress={() => speakSmart(bonusDebloque ? bonusJeu.nom : explicationVerrouille)}
                hitSlop={8}
              >
                <Text style={{ fontSize: 11 }}>🎤</Text>
              </Pressable>
              {locked && <Text style={styles.paysMarkerLock}>🔒</Text>}
            </Pressable>
          );
        })()}
      </View>

      {limitReached && (
        <View style={styles.blockedBanner}>
          <Noisette size={40} />
          <View style={{ flex: 1 }}>
            <Text style={styles.blockedText}>
              Tu as bien joué aujourd'hui ! Reviens demain pour continuer l'aventure.
            </Text>
            <Pressable onPress={() => setShowGate(true)}>
              <Text style={styles.blockedLink}>Demander à un parent de débloquer</Text>
            </Pressable>
          </View>
        </View>
      )}

      <ParentGateModal
        visible={showGate}
        expectedPin={expectedPin}
        onCancel={() => setShowGate(false)}
        onSuccess={(extraMinutes) => {
          setShowGate(false);
          grantExtraMinutes(extraMinutes);
        }}
      />
    </ScrollView>
  );
}

// ============================================================
// Écran : Le Pont des Lettres
// ============================================================
const TOTAL_ROUNDS = 8;

// Legere variation de difficulte AU SEIN d'une meme session (8 manches) :
// un peu plus facile sur les 2 premieres manches, un peu plus dur sur les
// 2 dernieres, le reste au cran normal. But : casser la sensation de
// repetition d'une session ou toutes les manches sont rigoureusement au
// meme niveau, sans changer le calcul du cran a la fin de la session (qui
// continue de se baser sur le cran "normal", pas sur ces variations
// ponctuelles).
function difficultyOffsetForRound(roundNumber, totalRounds) {
  if (roundNumber <= 2) return -1;
  if (roundNumber >= totalRounds - 1) return 1;
  return 0;
}
function rungWithSessionRamp(baseRung, roundNumber, totalRounds, maxRungCap) {
  const cap = maxRungCap ?? MAX_CONTENT_RUNG;
  const offset = difficultyOffsetForRound(roundNumber, totalRounds);
  return Math.max(1, Math.min(cap, baseRung + offset));
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Groupes de graphies qui se PRONONCENT PAREIL en francais (retour de
// Thierry sur Sons Magiques : "O"/"EAU", "C"/"K"/"QU", "F"/"PH",
// "TION"/"SION" sonnent identiques - les proposer comme des choix
// distincts dans un exercice d'ecoute est injuste, quelle que soit
// l'orthographe choisie par l'enfant, c'est le meme son a l'oreille).
const GROUPES_PHONETIQUEMENT_EQUIVALENTS = [
  ['o', 'au', 'eau'],
  ['c', 'k', 'qu'],
  ['f', 'ph'],
  ['s', 'ss'],
  ['tion', 'sion'],
  ['in', 'ain', 'ein', 'yn', 'ym', 'im'],
  ['an', 'en', 'am', 'em'],
  ['on', 'om'],
  ['e', 'ai', 'ei'],
];

function grapheEquivalent(a, b) {
  const na = String(a).trim().toLowerCase();
  const nb = String(b).trim().toLowerCase();
  if (na === nb) return true;
  return GROUPES_PHONETIQUEMENT_EQUIVALENTS.some((g) => g.includes(na) && g.includes(nb));
}

// Retire les leurres phonetiquement equivalents a la bonne reponse. Si ca
// laisse moins de 2 options (cas rare mais reel : "C"/"K"/"QU" sonnent
// TOUS pareil, filtrer ne laisse alors que la bonne reponse seule), on
// complete avec des lettres de secours clairement differentes plutot que
// de revenir aux leurres trompeurs d'origine.
const POOL_LEURRES_SECOURS = ['l', 'm', 'r', 'v', 't', 'n', 'p', 'b', 'd', 'j'];
function filtrerLeurresEquivalents(options, correct) {
  const filtrees = options.filter((o) => o === correct || !grapheEquivalent(o, correct));
  if (filtrees.length >= 2) return filtrees;
  const resultat = [...filtrees];
  const dejaPresents = new Set(resultat.map((o) => String(o).toLowerCase()));
  for (const candidat of shuffle(POOL_LEURRES_SECOURS)) {
    if (resultat.length >= Math.max(2, options.length)) break;
    if (dejaPresents.has(candidat) || grapheEquivalent(candidat, correct)) continue;
    resultat.push(candidat);
    dejaPresents.add(candidat);
  }
  return resultat;
}

// Compare une reponse donnee et la bonne reponse attendue - utilise une
// comparaison NUMERIQUE (avec tolerance) quand les deux valeurs sont des
// nombres, plutot qu'une comparaison de texte brute. Corrige un vrai bug :
// String(95) !== String(95.0) par exemple, ce qui pouvait refuser a tort
// un calcul par ailleurs juste (retour de Thierry sur la Balance de la
// Prairie). Retombe sur une comparaison texte (avec equivalence
// phonetique) pour les reponses non numeriques (lettres, mots...).
function reponsesEquivalentes(value, correct) {
  const numValue = Number(value);
  const numCorrect = Number(correct);
  if (value !== '' && correct !== '' && !Number.isNaN(numValue) && !Number.isNaN(numCorrect)) {
    return Math.abs(numValue - numCorrect) < 0.005;
  }
  return String(value) === String(correct) || grapheEquivalent(value, correct);
}

// Pour la lecture a voix haute : les lettres/syllabes s'epellent sans espace
// (CHAT), mais des mots ou des phrases entieres doivent etre separes par un
// espace, sinon la lecture devient incomprehensible.
// Les synthese vocales generiques (Android/iOS) prononcent une lettre isolee
// par son NOM alphabetique ("b" -> "bé") et non son SON phonetique ("beu"),
// ce qui est trompeur pour l'apprentissage de la lecture. On remplace donc
// les consonnes isolees par une orthographe approximative qui force la
// bonne prononciation a l'oral, sans jamais toucher a ce qui est affiche.
//
// Complete pour couvrir aussi les sons composes (digrammes/trigrammes) :
// sans ca, "ch" etait epele lettre par lettre ("c" - "h") au lieu d'etre
// prononce comme un seul son "che" - meme souci pour les voyelles nasales
// (an, on, in...) et les groupes vocaliques (ou, oi, eu...). Le plus long
// token correspondant est cherche en priorite (voir speechFriendlyToken)
// pour qu'un mot contenant "ch" ou "an" utilise le bon groupe plutot que
// de retomber sur les lettres separees.
const PHONEME_SPEECH_MAP = {
  // Consonnes isolees (son, pas le nom de la lettre)
  b: 'beu', c: 'keu', d: 'deu', f: 'feu', g: 'gueu', j: 'jeu', k: 'keu',
  l: 'leu', m: 'meu', n: 'neu', p: 'peu', q: 'keu', r: 'reu', s: 'seu',
  t: 'teu', v: 'veu', w: 'oueu', x: 'kseu', z: 'zeu', y: 'i',
  // Digrammes/trigrammes consonantiques
  ch: 'che', gn: 'gne', ph: 'fe', qu: 'ke', gu: 'gue',
  // Voyelles nasales
  an: 'an', en: 'an', am: 'an', em: 'an',
  on: 'on', om: 'on',
  in: 'in', im: 'in', ain: 'in', aim: 'in', ein: 'in', yn: 'in', ym: 'in',
  un: 'un', um: 'un',
  oin: 'ouin', ien: 'ien',
  // Groupes vocaliques
  ou: 'ou', oi: 'oi', oy: 'oi', eu: 'eu', oeu: 'eu', œu: 'eu',
  au: 'o', eau: 'o', ai: 'è', ei: 'è',
  ill: 'ille', ail: 'aille', eil: 'eille',
};

function speechFriendlyToken(token) {
  const lower = String(token).toLowerCase();
  if (PHONEME_SPEECH_MAP[lower] != null) return PHONEME_SPEECH_MAP[lower];
  // Le token entier ne correspond a rien de connu (probablement un mot ou
  // un groupe non repertorie) : on tente de reconnaitre un digramme/
  // trigramme au DEBUT du token (le plus long en priorite), pour au moins
  // bien prononcer son amorce, plutot que de tout laisser tel quel.
  const cles = Object.keys(PHONEME_SPEECH_MAP).sort((a, b) => b.length - a.length);
  for (const cle of cles) {
    if (lower.startsWith(cle)) {
      return PHONEME_SPEECH_MAP[cle] + lower.slice(cle.length);
    }
  }
  return token;
}

function joinSequenceForSpeech(sequence, niveau) {
  const modeMots = ['ce1', 'ce2', 'cm1', 'cm2', '6e'].includes(niveau);
  if (modeMots) return sequence.join(' ');
  return sequence.map(speechFriendlyToken).join('');
}

function PontDesLettresScreen({ route, navigation }) {
  useEffect(() => { stopBgMusic(); }, []); // pas de musique pendant les jeux, pour la concentration

  const { profil } = route.params;
  const [loading, setLoading] = useState(true);
  const [miniJeuId, setMiniJeuId] = useState(null);
  const [rung, setRung] = useState(() => rungFromGradeAndPalier(profil.niveau_defaut, 1));
  const toastNiveau = useNiveauSuperieurDetector(rung, miniJeuId, profil.id);
  const [round, setRound] = useState(1);
  const [current, setCurrent] = useState(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [foundLetters, setFoundLetters] = useState([]);
  const [usedTokens, setUsedTokens] = useState([]);
  const [tokens, setTokens] = useState([]);
  const [feedback, setFeedback] = useState(null);
  const [sessionDone, setSessionDone] = useState(false);
  const errorsThisRound = useRef(0);
  const errorsTotal = useRef(0);
  const shownIds = useRef(new Set());
  const startedAt = useRef(Date.now());
  const memosConfig = useRef(null);
  // Garde-fou contre les reponses au hasard : detecte les erreurs donnees
  // trop vite pour avoir ete vraiment reflechies, plusieurs fois de suite.
  const [transitioning, setTransitioning] = useState(null);
  const [showConfetti, setShowConfetti] = useState(false);
  const pendingNextRung = useRef(null);
  const { extraMinutesGranted } = useContext(ExtraTimeContext);
  const { baseRemaining } = useTimeBudget(profil);
  const liveRemaining = useLiveCountdown(baseRemaining);
  const effectiveRemainingIci = baseRemaining != null ? liveRemaining + extraMinutesGranted * 60 : null;
  const limiteAtteinteIci = effectiveRemainingIci != null && effectiveRemainingIci <= 0;

  // Calibrage adaptatif : chaque mot assemble sans aucune erreur compte
  // comme une "manche" reussie (un mot = une manche de calibrage, plutot
  // que la session complete de TOTAL_ROUNDS mots). Seules les erreurs
  // determinent la montee/descente, jamais le temps.
  const [calibPhase, setCalibPhase] = useState('checking');
  const [calibRoundIndex, setCalibRoundIndex] = useState(0);
  const calibCurrentRungRef = useRef(1);
  const calibStepPhaseRef = useRef('montee');
  const calibRoundsMonteeRef = useRef(0);
  const calibRoundsDescenteRef = useRef(0);
  const calibErrorsRef = useRef(0);
  const CALIB_SAUTS_MONTEE = [2, 4, 6, 6];

  useEffect(() => {
    fetchMemosConfig(profil.famille_id).then((cfg) => { memosConfig.current = cfg; });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profil.famille_id]);

  // Ne lit automatiquement que lorsqu'il n'y a AUCUNE image pour deviner
  // le mot (sinon, la voix reste juste disponible en appuyant dessus).
  useEffect(() => {
    if (!current || current.icon) return;
    let cancelled = false;
    const isModelMode = !!current.options;
    const instruction = isModelMode ? 'Trouve la lettre.' : 'Écoute et assemble le mot.';
    const speechNiveau = gradeAndPalierFromRung(rung).niveau;
    const parts = [instruction, joinSequenceForSpeech(current.sequence, speechNiveau)];
    (async () => {
      for (const part of parts) {
        if (cancelled) return;
        await speakSmart(part);
      }
    })();
    return () => {
      cancelled = true;
      Speech.stop();
    };
  }, [current]);

  const loadRound = useCallback(async (jeuId, niveau, palierValue) => {
    setLoading(true);
    setFeedback(null);
    errorsThisRound.current = 0;
    setStepIndex(0);
    setFoundLetters([]);
    setUsedTokens([]);

    const { data } = await supabase
      .from('contenu_mini_jeu')
      .select('id, donnees')
      .eq('mini_jeu_id', jeuId)
      .eq('niveau', niveau)
      .eq('palier', palierValue)
      .eq('actif', true)
      .limit(30);

    // Evite de repeter un element deja vu dans CETTE session ; si le stock
    // de contenu est epuise, on autorise de nouveau les repetitions.
    let pool = (data ?? []).filter((r) => !shownIds.current.has(r.id));
    if (pool.length === 0) {
      shownIds.current.clear();
      pool = data ?? [];
    }
    const pick = pool[Math.floor(Math.random() * pool.length)] ?? data?.[0];
    if (!pick) {
      setLoading(false);
      return;
    }
    shownIds.current.add(pick.id);
    const donnees = pick.donnees;
    setCurrent(donnees);

    const base = donnees.options ? donnees.options.slice() : donnees.sequence.slice();
    const withDistractors = donnees.distractors ? base.concat(donnees.distractors) : base;
    setTokens(shuffle(withDistractors));
    setLoading(false);
  }, []);

  function terminerCalibrage(jeuId, finalRung) {
    (async () => {
      try {
        await supabase.from('progression').upsert(
          {
            profil_id: profil.id,
            mini_jeu_id: jeuId,
            palier_actuel: finalRung,
            details: { streak: 0 },
            temps_reference_secondes: null,
            echecs_consecutifs: 0,
          },
          { onConflict: 'profil_id,mini_jeu_id' }
        );
      } catch (e) {
        // Non bloquant.
      }
    })();
    setRung(finalRung);
    errorsTotal.current = 0;
    setRound(1);
    setCalibPhase('play');
    const { niveau, palier: palierValue } = gradeAndPalierFromRung(rungWithSessionRamp(finalRung, 1, TOTAL_ROUNDS, MAX_CONTENT_RUNG));
    loadRound(jeuId, niveau, palierValue);
  }

  function handleCalibrationResult(jeuId, isCorrect) {
    setCalibRoundIndex((i) => i + 1);
    calibErrorsRef.current = 0;
    if (calibStepPhaseRef.current === 'montee') {
      calibRoundsMonteeRef.current += 1;
      if (!isCorrect) {
        calibStepPhaseRef.current = 'descente';
        calibCurrentRungRef.current = Math.max(1, calibCurrentRungRef.current - 2);
        const { niveau, palier } = gradeAndPalierFromRung(calibCurrentRungRef.current);
        loadRound(jeuId, niveau, palier);
        return;
      }
      if (calibRoundsMonteeRef.current >= 4) {
        terminerCalibrage(jeuId, Math.min(MAX_CONTENT_RUNG, calibCurrentRungRef.current));
        return;
      }
      const saut = CALIB_SAUTS_MONTEE[calibRoundsMonteeRef.current] ?? 6;
      calibCurrentRungRef.current = Math.min(MAX_CONTENT_RUNG, calibCurrentRungRef.current + saut);
      const { niveau, palier } = gradeAndPalierFromRung(calibCurrentRungRef.current);
      loadRound(jeuId, niveau, palier);
      return;
    }

    calibRoundsDescenteRef.current += 1;
    if (isCorrect) {
      terminerCalibrage(jeuId, Math.min(MAX_CONTENT_RUNG, calibCurrentRungRef.current));
      return;
    }
    if (calibRoundsDescenteRef.current >= 3) {
      terminerCalibrage(jeuId, Math.min(MAX_CONTENT_RUNG, calibCurrentRungRef.current));
      return;
    }
    calibCurrentRungRef.current = Math.max(1, calibCurrentRungRef.current - 2);
    const { niveau, palier } = gradeAndPalierFromRung(calibCurrentRungRef.current);
    loadRound(jeuId, niveau, palier);
  }

  // Recupere le jeu et le cran de difficulte sauvegarde, puis lance la
  // premiere manche avec ce cran precis (le cran reste fixe pendant toute
  // la session : seule la fin de session peut le faire evoluer).
  useEffect(() => {
    (async () => {
      const { data: jeu } = await supabase
        .from('mini_jeux')
        .select('id')
        .eq('code', 'pont_des_lettres')
        .single();
      if (!jeu) return;
      setMiniJeuId(jeu.id);

      const { data: prog } = await supabase
        .from('progression')
        .select('palier_actuel')
        .eq('profil_id', profil.id)
        .eq('mini_jeu_id', jeu.id)
        .maybeSingle();

      if (!prog) {
        const base = Math.min(MAX_CONTENT_RUNG, rungFromGradeAndPalier(profil.niveau_defaut, 1));
        calibCurrentRungRef.current = base;
        calibStepPhaseRef.current = 'montee';
        calibRoundsMonteeRef.current = 0;
        calibRoundsDescenteRef.current = 0;
        calibErrorsRef.current = 0;
        setCalibRoundIndex(0);
        setCalibPhase('calibrating');
        const { niveau, palier } = gradeAndPalierFromRung(base);
        loadRound(jeu.id, niveau, palier);
        return;
      }

      const startRung = prog.palier_actuel;
      setRung(startRung);
      setCalibPhase('play');
      const { niveau, palier: palierValue } = gradeAndPalierFromRung(rungWithSessionRamp(startRung, 1, TOTAL_ROUNDS, MAX_CONTENT_RUNG));
      loadRound(jeu.id, niveau, palierValue);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profil.id]);

  function speak(text) {
    speakSmart(text);
  }

  const [sessionSummary, setSessionSummary] = useState(null);

  async function finishSession() {
    if (!miniJeuId) return;
    const durationSeconds = Math.round((Date.now() - startedAt.current) / 1000);
    const tempsMoyenParManche = Math.round(durationSeconds / TOTAL_ROUNDS);
    const precomputedRung = await computeStreakRung({
      profil, miniJeuId, currentRung: rung, wasPerfect: errorsTotal.current <= 1, maxRung: MAX_CONTENT_RUNG,
      erreursTotal: errorsTotal.current, totalRounds: TOTAL_ROUNDS, dureeMoyenneManche: tempsMoyenParManche,
    });
    const summary = await completeSession({
      profil, miniJeuId, currentRung: rung,
      erreursTotal: errorsTotal.current,
      dureeSecondes: durationSeconds,
      totalRounds: TOTAL_ROUNDS,
      startedAt: startedAt.current,
      tempsMoyenParManche,
      precomputedRung,
    });

    // Reussite ET du temps de jeu restant : on propose de continuer sur le
    // niveau suivant sans repasser par la carte - mais c'est desormais
    // l'enfant qui choisit, via un bouton "Continuer", plutot qu'un
    // enchainement automatique impose.
    if (summary.direction === 'up' && !limiteAtteinteIci) {
      const messages = [
        `Bravo ${speechFriendlyName(profil.prenom)}, niveau suivant ! Touche le bouton pour continuer.`,
        `Excellent ${speechFriendlyName(profil.prenom)} ! Touche continuer si tu veux jouer encore.`,
        `Trop fort ${speechFriendlyName(profil.prenom)} ! Appuie sur continuer pour la suite.`,
      ];
      const msg = messages[Math.floor(Math.random() * messages.length)];
      setTransitioning(msg);
      speakSmart(msg);
      pendingNextRung.current = summary.newRung;
      return;
    }

    // Meme sans montee de niveau (echec ou stagnation), on garde la
    // possibilite de reprendre directement au meme niveau sans repasser
    // par la carte, tant qu'il reste du temps de jeu.
    pendingNextRung.current = summary.newRung;
    setSessionSummary(summary);
    setSessionDone(true);
  }

  function proceedToNextLevel() {
    const newRung = pendingNextRung.current;
    setTransitioning(null);
    setSessionDone(false); // sinon l'ecran de fin reste bloque a l'affichage pour toujours
    errorsTotal.current = 0;
    startedAt.current = Date.now();
    setRung(newRung);
    setRound(1);
    const { niveau, palier } = gradeAndPalierFromRung(rungWithSessionRamp(newRung, 1, TOTAL_ROUNDS, MAX_CONTENT_RUNG));
    loadRound(miniJeuId, niveau, palier);
  }

  function onTokenPress(token, index) {
    if (!current || !miniJeuId) return;
    const expected = current.sequence[stepIndex];

    if (token === expected) {
      setUsedTokens((u) => [...u, token + '#' + index]);
      setFoundLetters((f) => [...f, token]);
      const nextStep = stepIndex + 1;

      if (nextStep === current.sequence.length) {
        setFeedback('Bravo !');
        setShowConfetti(true);
        setTimeout(() => setShowConfetti(false), 800);
        maybePlayMemo(memosConfig.current, 'bonne_reponse');

        if (calibPhase === 'calibrating') {
          const isCorrect = calibErrorsRef.current === 0;
          setTimeout(() => handleCalibrationResult(miniJeuId, isCorrect), 500);
          return;
        }

        maybeSpeakMidSessionEncouragement(round);
        setTimeout(async () => {
          if (round >= TOTAL_ROUNDS) {
            await finishSession();
          } else {
            setRound((r) => r + 1);
            const { niveau, palier } = gradeAndPalierFromRung(rungWithSessionRamp(rung, round + 1, TOTAL_ROUNDS, MAX_CONTENT_RUNG));
            loadRound(miniJeuId, niveau, palier);
          }
        }, 500);
      } else {
        setStepIndex(nextStep);
      }
    } else {
      if (calibPhase === 'calibrating') {
        calibErrorsRef.current += 1;
        setFeedback('Essaie encore !');
        setTimeout(() => setFeedback(null), 500);
        return;
      }
      errorsThisRound.current += 1;
      errorsTotal.current += 1;
      setFeedback('Essaie encore !');
      maybePlayMemo(memosConfig.current, 'mauvaise_reponse');
      setTimeout(() => setFeedback(null), 500);
    }
  }

  if (sessionDone) {
    return <SessionEndScreen profil={profil} summary={sessionSummary} navigation={navigation} onContinue={!limiteAtteinteIci ? proceedToNextLevel : undefined} />;
  }

  if (transitioning) {
    return (
      <View style={styles.center}>
        <BouncingWrap><Noisette size={80} /></BouncingWrap>
        <Text style={{ fontSize: 22, fontWeight: '800', color: colors.mossDeep, textAlign: 'center', marginTop: 16 }}>
          {transitioning}
        </Text>
        <Text style={{ fontSize: 30, marginTop: 8 }}>🎉</Text>
        <Pressable style={[styles.button, { marginTop: 24, paddingHorizontal: 32 }]} onPress={proceedToNextLevel}>
          <Text style={styles.buttonText}>▶️ Continuer</Text>
        </Pressable>
      </View>
    );
  }

  if (loading || !current) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.mossDeep} />
      </View>
    );
  }

  const isModelMode = !!current.options;

  return (
    <ScrollView contentContainerStyle={[styles.gameScreenScroll, { backgroundColor: themeBgForGame('pont_des_lettres') }]}>
      <View style={styles.topBar}>
        <Pressable onPress={() => navigation.goBack()}>
          <Text style={styles.back}>‹</Text>
        </Pressable>
        {calibPhase === 'calibrating' ? <TestNiveauPill /> : (
          <Text style={styles.gameTitle}>🌉 Le Pont des Lettres</Text>
        )}
        {calibPhase === 'play' && (
          <Pressable
            onPress={() => {
              Alert.alert(
                'Refaire le calibrage ?',
                "On va reposer quelques questions pour retrouver le bon niveau. C'est rapide !",
                [
                  { text: 'Annuler', style: 'cancel' },
                  {
                    text: 'Oui, on y va !',
                    onPress: () => {
                      const base = Math.min(MAX_CONTENT_RUNG, rungFromGradeAndPalier(profil.niveau_defaut, 1));
                      calibCurrentRungRef.current = base;
                      calibStepPhaseRef.current = 'montee';
                      calibRoundsMonteeRef.current = 0;
                      calibRoundsDescenteRef.current = 0;
                      calibErrorsRef.current = 0;
                      setCalibRoundIndex(0);
                      setCalibPhase('calibrating');
                      const { niveau, palier } = gradeAndPalierFromRung(base);
                      loadRound(miniJeuId, niveau, palier);
                    },
                  },
                ]
              );
            }}
            hitSlop={10}
          >
            <Text style={{ fontSize: 20 }}>🔄</Text>
          </Pressable>
        )}
        <Text style={styles.roundLabel}>
          {calibPhase === 'calibrating' ? `Manche ${calibRoundIndex + 1}` : `${round}/${TOTAL_ROUNDS}`}
        </Text>
      </View>

      <NiveauBadge rung={rung} />
      {toastNiveau != null && <NiveauSuperieurToast rung={toastNiveau} />}

      <View style={styles.gameCharacter}>
        <BouncingWrap><Maestro size={48} /></BouncingWrap>
        <ConfettiBurst trigger={showConfetti} />
      </View>

      <View style={styles.promptZone}>
        {current.icon ? (
          <Pressable onPress={() => speak(joinSequenceForSpeech(current.sequence, gradeAndPalierFromRung(rung).niveau))}>
            <Text style={styles.icon}>{current.icon}</Text>
          </Pressable>
        ) : (
          <Pressable style={styles.listenButton} onPress={() => speak(joinSequenceForSpeech(current.sequence, gradeAndPalierFromRung(rung).niveau))}>
            <Text style={styles.listenText}>🎤 Écouter</Text>
          </Pressable>
        )}

        {isModelMode ? null : (
          <View style={styles.slots}>
            {current.sequence.map((_, i) => (
              <View key={i} style={styles.slot}>
                <Text style={styles.slotText} numberOfLines={1} adjustsFontSizeToFit>
                  {foundLetters[i] ?? ''}
                </Text>
              </View>
            ))}
          </View>
        )}
      </View>

      {feedback && (
        <PopIn key={feedback + round}>
          <Text
            style={[
              styles.feedback,
              feedback === 'Bravo !' ? styles.feedbackSuccess : styles.feedbackError,
            ]}
          >
            {feedback}
          </Text>
        </PopIn>
      )}

      <View style={styles.answerZone}>
        <Text style={styles.answerZoneLabel}>Assemble ici</Text>
        <View style={styles.stonesWrap}>
          {tokens.map((token, i) => {
            const used = usedTokens.includes(token + '#' + i);
            const bg = STONE_COLORS[i % STONE_COLORS.length];
            return (
              <Pressable
                key={i}
                disabled={used}
                onPress={() => onTokenPress(token, i)}
                hitSlop={6}
                style={[
                  styles.stone,
                  { backgroundColor: bg },
                  used && styles.stoneUsed,
                ]}
              >
                <Text style={styles.stoneText} numberOfLines={1} adjustsFontSizeToFit>
                  {token}
                </Text>
                {!used && (
                  <Pressable
                    style={styles.stoneListenBtn}
                    onPress={() => (token.length <= 2 ? speakPhonemeOuTexte(token) : speakSmart(token))}
                    hitSlop={8}
                  >
                    <Text style={{ fontSize: 11 }}>🎤</Text>
                  </Pressable>
                )}
              </Pressable>
            );
          })}
        </View>
      </View>
    </ScrollView>
  );
}

// ============================================================
// Écran de fin de session partagé (résultat, montée d'avatar, récompense)
// ============================================================
function BouncingEmoji({ emoji, size }) {
  const bounce = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(bounce, { toValue: -10, duration: 450, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(bounce, { toValue: 0, duration: 450, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [bounce]);

  return (
    <Animated.Text style={{ fontSize: size ?? 56, transform: [{ translateY: bounce }] }}>
      {emoji}
    </Animated.Text>
  );
}

function BouncingWrap({ children, size }) {
  const bounce = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(bounce, { toValue: -8, duration: 500, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(bounce, { toValue: 0, duration: 500, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [bounce]);

  return (
    <Animated.View style={{ transform: [{ translateY: bounce }] }}>
      {children}
    </Animated.View>
  );
}

// Fait deriver doucement un emoji d'un cote a l'autre (poisson qui nage,
// oiseau qui vole, nuage qui flotte, flocon...), pour donner vie au decor
// sans distraire de l'essentiel.
function DriftingDecor({ emoji, size = 22, top, left, duration = 6000, delay = 0, vertical = false }) {
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(anim, { toValue: 1, duration, delay, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(anim, { toValue: 0, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [anim, duration, delay]);

  const translate = anim.interpolate({ inputRange: [0, 1], outputRange: [-18, 18] });
  const transform = vertical ? [{ translateY: translate }] : [{ translateX: translate }];

  return (
    <Animated.Text
      style={{ position: 'absolute', top, left, fontSize: size, transform }}
    >
      {emoji}
    </Animated.Text>
  );
}

// Petite explosion de confettis/etincelles a chaque bonne reponse, pour un
// retour visuel plus marquant qu'un simple texte "Bravo !".
function ConfettiBurst({ trigger }) {
  const particles = useRef(
    Array.from({ length: 10 }).map(() => ({
      anim: new Animated.Value(0),
      emoji: ['✨', '🎉', '⭐', '🌟'][Math.floor(Math.random() * 4)],
      angle: Math.random() * Math.PI * 2,
      distance: 50 + Math.random() * 55,
    }))
  ).current;

  useEffect(() => {
    if (!trigger) return;
    particles.forEach((p) => {
      p.anim.setValue(0);
      Animated.timing(p.anim, { toValue: 1, duration: 750, useNativeDriver: true }).start();
    });
  }, [trigger]);

  if (!trigger) return null;

  return (
    <View style={styles.confettiContainer} pointerEvents="none">
      {particles.map((p, i) => {
        const translateX = p.anim.interpolate({ inputRange: [0, 1], outputRange: [0, Math.cos(p.angle) * p.distance] });
        const translateY = p.anim.interpolate({ inputRange: [0, 1], outputRange: [0, Math.sin(p.angle) * p.distance] });
        const opacity = p.anim.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 1, 0] });
        const scale = p.anim.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 1.4, 0.8] });
        return (
          <Animated.Text
            key={i}
            style={[styles.confettiParticle, { transform: [{ translateX }, { translateY }, { scale }], opacity }]}
          >
            {p.emoji}
          </Animated.Text>
        );
      })}
    </View>
  );
}

// ============================================================
// Systeme de "Niveau" visible (1 a 21, meme echelle que le rang interne
// MS-1 a CM2-3) - retour de Thierry : les enfants ne voyaient jamais leur
// progression concretement, ce qui les demotivait et les poussait a
// "zapper" les jeux qui leur plaisent le moins. Affiche desormais un
// badge clair "Niveau X" dans chaque jeu, avec une petite animation de
// celebration quand il augmente.
function NiveauBadge({ rung }) {
  if (rung == null) return null;
  return (
    <View style={{
      flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.mossSoft,
      borderRadius: 12, paddingHorizontal: 10, paddingVertical: 3, alignSelf: 'center',
    }}>
      <Text style={{ fontSize: 12, fontWeight: '800', color: colors.mossDeep }}>
        ⭐ Niveau {rung}
      </Text>
    </View>
  );
}

function NiveauSuperieurToast({ rung }) {
  if (rung == null) return null;
  return (
    <PopIn style={{
      position: 'absolute', top: 60, alignSelf: 'center', backgroundColor: colors.gold,
      borderRadius: 16, paddingHorizontal: 18, paddingVertical: 10, zIndex: 20, elevation: 6,
    }}>
      <Text style={{ fontWeight: '900', color: '#fff', fontSize: 15 }}>
        🎉 Niveau {rung} débloqué !
      </Text>
    </PopIn>
  );
}

// Detecte une augmentation du rang (donc du "Niveau" affiche) entre deux
// rendus et retourne le nombre de niveaux gagnes pour attribuer les
// etoiles correspondantes - un seul niveau gagne la plupart du temps,
// mais un saut de calibrage peut en gagner plusieurs d'un coup.
function useNiveauSuperieurDetector(rung, miniJeuId, profilId) {
  const [toastRung, setToastRung] = useState(null);
  const rungPrecedentRef = useRef(rung);
  useEffect(() => {
    if (rung == null || rungPrecedentRef.current == null) {
      rungPrecedentRef.current = rung;
      return;
    }
    if (rung > rungPrecedentRef.current) {
      const gain = rung - rungPrecedentRef.current;
      setToastRung(rung);
      setTimeout(() => setToastRung(null), 2200);
      if (miniJeuId && profilId) {
        attribuerEtoilesNiveau(profilId, miniJeuId, gain).catch(() => {});
      }
    }
    rungPrecedentRef.current = rung;
  }, [rung, miniJeuId, profilId]);
  return toastRung;
}

// Seuil de "droit a recompense parent" personnalise par enfant - retour
// de Thierry : un chiffre fixe pour tous n'a pas de sens vu les ecarts de
// rythme. Calcule pour Jules et Emma a partir de leur vitesse de
// progression calendaire reelle, projetee sur 2 mois a 80 min/semaine -
// voir scripts/calcul-objectifs-etoiles-v3.js. IMPORTANT : le rythme brut
// observe est gonfle par les sauts de calibrage initiaux (jusqu'a 15
// niveaux d'un coup par jeu) - le rythme "brut" impliquerait par exemple
// que Jules termine TOUS les niveaux de TOUS les jeux en seulement 2,6
// mois, ce qui n'est pas soutenable dans la duree. Une decote de securite
// a donc ete appliquee (70% pour Jules, 19% pour Emma - plus forte quand
// le rythme brut est le plus irrealiste). A recalculer dans quelques
// semaines une fois que la phase de calibrage initiale sera derriere eux
// et que le rythme observe sera plus representatif d'un rythme de
// croisiere reel.
const SEUIL_RECOMPENSE_PAR_PROFIL = {
  '24f80536-8adc-419f-b120-5ba932982388': 11, // Jules
  '915613d3-f506-4a0f-ad6a-8b459ff33db5': 10, // Emma
};
const SEUIL_RECOMPENSE_DEFAUT = 10;

function seuilRecompensePersonnalise(profilId) {
  return SEUIL_RECOMPENSE_PAR_PROFIL[profilId] ?? SEUIL_RECOMPENSE_DEFAUT;
}

// Attribue 1 etoile par niveau gagne pour ce jeu - stockee directement
// dans progression.details (deja un champ flexible existant, pas besoin
// de nouvelle table). Le "droit a recompense parent" n'est jamais
// stocke : il est recalcule a la volee partout ou c'est affiche (voir
// moyenneEtoilesProfil), donc rien a synchroniser.
async function attribuerEtoilesNiveau(profilId, miniJeuId, gain) {
  try {
    const { data: existant } = await supabase
      .from('progression')
      .select('details')
      .eq('profil_id', profilId)
      .eq('mini_jeu_id', miniJeuId)
      .maybeSingle();
    const details = existant?.details ?? {};
    const nouveauTotal = (details.etoiles ?? 0) + gain;
    await supabase.from('progression').upsert({
      profil_id: profilId, mini_jeu_id: miniJeuId,
      details: { ...details, etoiles: nouveauTotal },
    }, { onConflict: 'profil_id,mini_jeu_id' });
  } catch (e) {
    // Non bloquant : la progression du jeu ne doit jamais dependre de ceci.
  }
}

// Moyenne d'etoiles sur tous les jeux joues par ce profil - comparee au
// seuil personnalise (seuilRecompensePersonnalise) pour savoir si le
// droit a recompense parent est atteint. Calculee a la volee, jamais
// stockee.
async function moyenneEtoilesProfil(profilId) {
  try {
    const { data } = await supabase
      .from('progression')
      .select('details')
      .eq('profil_id', profilId);
    if (!data || data.length === 0) return 0;
    const total = data.reduce((s, row) => s + (row.details?.etoiles ?? 0), 0);
    return total / data.length;
  } catch (e) {
    return 0;
  }
}

function PopIn({ children, delay, style }) {
  const scale = useRef(new Animated.Value(0.7)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.spring(scale, { toValue: 1, delay: delay ?? 0, friction: 6, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 1, delay: delay ?? 0, duration: 300, useNativeDriver: true }),
    ]).start();
  }, [scale, opacity, delay]);

  return (
    <Animated.View style={[style, { opacity, transform: [{ scale }] }]}>
      {children}
    </Animated.View>
  );
}

// Lit un texte a voix haute en le decoupant phrase par phrase (plus
// intelligible pour les textes longs) et en ralentissant le debit quand
// le texte est long. Renvoie une promesse resolue une fois la lecture finie,
// pour pouvoir enchainer plusieurs textes proprement.
// Encouragement discret, une seule fois par session (a la 5e des 8 manches,
// jamais a chaque bonne reponse), avec une formulation tiree au hasard pour
// ne jamais dire toujours la meme phrase.
const MIDSESSION_ENCOURAGEMENTS = [
  'Continue comme ça, tu es sur la bonne voie !',
  'Bravo, tu progresses bien !',
  "C'est du très bon travail, continue !",
  'Tu es en train de bien t\'en sortir !',
  'Belle énergie, garde ce rythme !',
  'Super, tu gères bien jusqu\'ici !',
];
function maybeSpeakMidSessionEncouragement(round) {
  if (round === 5) {
    const msg = MIDSESSION_ENCOURAGEMENTS[Math.floor(Math.random() * MIDSESSION_ENCOURAGEMENTS.length)];
    speakSmart(msg);
  }
}

// Retire les emojis et symboles du prenom avant de le donner a la voix :
// certains moteurs vocaux plantent ou bloquent en essayant de "prononcer"
// un emoji, alors que ca ne pose aucun probleme a l'affichage.
function speechFriendlyName(name) {
  const cleaned = String(name ?? '')
    .replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}\uFE0F]/gu, '')
    .trim();
  return cleaned || 'Champion';
}

// Construit de vraies phrases pour l'histoire d'un animal debloque, au
// lieu de juxtaposer les champs bruts (retour de Thierry : "elle vit 3
// ans", pas juste "3 ans" balance tel quel). Comme il n'existe pas de
// champ "genre" par animal (100 animaux, feminin/masculin variable), on
// evite le piege du "il/elle" accorde a l'espece : le sujet "cet animal"
// (toujours masculin, quel que soit l'animal) sert de pivot neutre, et
// "il" s'accorde ensuite correctement avec "animal" - jamais faux,
// jamais besoin de donnee de genre supplementaire.
function phraseHistoireAnimal(fiche) {
  if (!fiche) return '';
  const phrases = [];
  if (fiche.habitat) phrases.push(`Cet animal vit dans ${fiche.habitat}.`);
  if (fiche.alimentation) phrases.push(`Il se nourrit de ${fiche.alimentation}.`);
  if (fiche.fait_amusant) {
    const dureeVie = String(fiche.fait_amusant).trim().match(/^\d+\s*(ans?|mois|semaines?|jours?)$/i);
    phrases.push(dureeVie ? `Il vit environ ${fiche.fait_amusant}.` : `Fait amusant : ${fiche.fait_amusant}.`);
  }
  return phrases.join(' ');
}

// ============================================================
// Musique d'ambiance de fond : joue sur la carte et les sentiers, jamais
// pendant les jeux (pour laisser la concentration), et se coupe
// automatiquement des qu'une voix parle (micro ou consigne), pour reprendre
// juste apres.
// ============================================================
// Registre des musiques d'ambiance disponibles - pour en ajouter une nouvelle
// plus tard, il suffit d'ajouter le fichier dans assets/audio/ et une ligne ici.
const MUSIC_TRACKS = {
  gentle_joy: { label: 'Douce et joyeuse', file: require('../assets/audio/sonican-sweet-children-music-loop-gentle-joy-290945.mp3') },
  dreamy: { label: 'Magique et rêveuse', file: require('../assets/audio/sonican-magical-children-music-dreamy-loop-569776.mp3') },
  jazzy: { label: 'Jazz enjoué', file: require('../assets/audio/sonican-children-jazz-fantasy-loop-536641.mp3') },
};
const DEFAULT_MUSIC_KEY = 'gentle_joy';

let bgMusicSound = null;
let bgMusicLoadedKey = null; // quelle piste est actuellement chargee
let bgMusicShouldPlay = false; // etat voulu (carte/sentier=true, jeu=false)
let bgMusicDucked = false; // temporairement coupee pour laisser parler la voix

async function ensureBgMusicLoaded(musicKey) {
  const key = MUSIC_TRACKS[musicKey] ? musicKey : DEFAULT_MUSIC_KEY;
  if (bgMusicSound && bgMusicLoadedKey === key) return bgMusicSound;
  // Le parent a change de musique, ou c'est le premier chargement : on
  // decharge l'ancienne piste avant de charger la nouvelle.
  if (bgMusicSound) {
    try { await bgMusicSound.unloadAsync(); } catch (e) {}
    bgMusicSound = null;
  }
  try {
    // Indispensable sur certains telephones pour que l'audio joue de facon
    // fiable (notamment en mode silencieux/vibreur) - sans ca, la lecture
    // peut echouer silencieusement selon la configuration de l'appareil.
    await Audio.setAudioModeAsync({
      playsInSilentModeIOS: true,
      staysActiveInBackground: false,
      shouldDuckAndroid: true,
    });
    const { sound } = await Audio.Sound.createAsync(MUSIC_TRACKS[key].file, { isLooping: true, volume: 0.35 });
    bgMusicSound = sound;
    bgMusicLoadedKey = key;
    return sound;
  } catch (e) {
    return null;
  }
}

async function startBgMusic(musicKey) {
  bgMusicShouldPlay = true;
  if (bgMusicDucked) return; // reprendra automatiquement a la fin de la voix en cours
  const sound = await ensureBgMusicLoaded(musicKey);
  if (sound) {
    try { await sound.playAsync(); } catch (e) {}
  }
}

async function stopBgMusic() {
  bgMusicShouldPlay = false;
  if (bgMusicSound) {
    try { await bgMusicSound.pauseAsync(); } catch (e) {}
  }
}

// Vrais bruits d'animaux enregistres (pas juste une devinette parlee) pour
// La Ronde des Lucioles - un enfant qui ne sait pas lire reconnait bien mieux
// un vrai son qu'une phrase decrivant ce son.
const LUCIOLES_SOUNDS = {
  '🦍': require('../assets/audio/animaux/gorille.mp3'),
  '🐤': require('../assets/audio/animaux/poussin.mp3'),
  '🐥': require('../assets/audio/animaux/poussin.mp3'),
  '🦜': require('../assets/audio/animaux/perroquet.mp3'),
  '🐒': require('../assets/audio/animaux/singe.mp3'),
  '🦆': require('../assets/audio/animaux/canard.mp3'),
  '🦉': require('../assets/audio/animaux/hibou.mp3'),
  '🐦': require('../assets/audio/animaux/oiseau.mp3'),
  '🐊': require('../assets/audio/animaux/crocodile.mp3'),
  '🐍': require('../assets/audio/animaux/serpent.mp3'),
  '🐘': require('../assets/audio/animaux/elephant.mp3'),
  '🦌': require('../assets/audio/animaux/cerf.mp3'),
  '🦊': require('../assets/audio/animaux/renard.mp3'),
  '🐆': require('../assets/audio/animaux/leopard.mp3'),
  '🐻': require('../assets/audio/animaux/ours.mp3'),
  '🦁': require('../assets/audio/animaux/lion.mp3'),
  '🐺': require('../assets/audio/animaux/loup.mp3'),
  '🦇': require('../assets/audio/animaux/chauve_souris.mp3'),
  '🐋': require('../assets/audio/animaux/baleine.mp3'),
  '🐃': require('../assets/audio/animaux/buffle.mp3'),
  '🐱': require('../assets/audio/animaux/chat.mp3'),
  '🐈‍⬛': require('../assets/audio/animaux/chat.mp3'),
  '🐴': require('../assets/audio/animaux/cheval.mp3'),
  '🐶': require('../assets/audio/animaux/chien.mp3'),
  '🐖': require('../assets/audio/animaux/cochon.mp3'),
  '🐷': require('../assets/audio/animaux/cochon.mp3'),
  '🐓': require('../assets/audio/animaux/coq.mp3'),
  '🦃': require('../assets/audio/animaux/dinde.mp3'),
  '🐰': require('../assets/audio/animaux/lapin.mp3'),
  '🐑': require('../assets/audio/animaux/mouton.mp3'),
  '🐔': require('../assets/audio/animaux/poule.mp3'),
  '🐯': require('../assets/audio/animaux/tigre.mp3'),
  '🐄': require('../assets/audio/animaux/vache.mp3'),
  '🐮': require('../assets/audio/animaux/vache.mp3'),
  '🐸': require('../assets/audio/animaux/grenouille.mp3'),
  '🐝': require('../assets/audio/animaux/abeille.mp3'),
  '🪰': require('../assets/audio/animaux/abeille.mp3'),
  '🦟': require('../assets/audio/animaux/moustique.mp3'),
  '🦗': require('../assets/audio/animaux/grillon.mp3'),
  // Vehicules, engins et phenomenes naturels
  '✈️': require('../assets/audio/divers/avion.mp3'),
  '🚗': require('../assets/audio/divers/voiture.mp3'),
  '🚂': require('../assets/audio/divers/train.mp3'),
  '🚄': require('../assets/audio/divers/train.mp3'),
  '🚆': require('../assets/audio/divers/train.mp3'),
  '🚊': require('../assets/audio/divers/train.mp3'),
  '🚁': require('../assets/audio/divers/helicoptere.mp3'),
  '🚀': require('../assets/audio/divers/fusee.mp3'),
  '🏍️': require('../assets/audio/divers/moto.mp3'),
  '🏎️': require('../assets/audio/divers/voiture_course.mp3'),
  '🚲': require('../assets/audio/divers/velo.mp3'),
  '⛵': require('../assets/audio/divers/bateau_voile.mp3'),
  '⛈️': require('../assets/audio/divers/orage.mp3'),
  '⚡': require('../assets/audio/divers/eclair.mp3'),
  '🌧️': require('../assets/audio/divers/pluie.mp3'),
  '🌪️': require('../assets/audio/divers/tornade.mp3'),
  '🌬️': require('../assets/audio/divers/vent.mp3'),
  '🌊': require('../assets/audio/divers/vague.mp3'),
  '🌋': require('../assets/audio/divers/volcan.mp3'),
  '❄️': require('../assets/audio/divers/glace.mp3'),
  '🍃': require('../assets/audio/divers/feuilles.mp3'),
  '⏰': require('../assets/audio/divers/reveil.mp3'),
  '🔥': require('../assets/audio/divers/feu.mp3'),
  '🎈': require('../assets/audio/divers/ballon.mp3'),
  '🧹': require('../assets/audio/divers/balai.mp3'),
  '🎸': require('../assets/audio/divers/guitare.mp3'),
  '🎐': require('../assets/audio/divers/carillon.mp3'),
  '🥁': require('../assets/audio/divers/tambour.mp3'),
  '🥤': require('../assets/audio/divers/boire_paille.mp3'),
  '☕': require('../assets/audio/divers/bouilloire.mp3'),
  '🍳': require('../assets/audio/divers/friture.mp3'),
  '⛏️': require('../assets/audio/divers/pioche.mp3'),
  '⛲': require('../assets/audio/divers/fontaine.mp3'),
  '🔨': require('../assets/audio/divers/marteau.mp3'),
  '🎺': require('../assets/audio/divers/trompette.mp3'),
  '🚪': require('../assets/audio/divers/porte.mp3'),
  '🔔': require('../assets/audio/divers/cloche.mp3'),
  '💧': require('../assets/audio/divers/eau_goutte.mp3'),
  '💦': require('../assets/audio/divers/eau_goutte.mp3'),
  '⛸️': require('../assets/audio/divers/patin_glace.mp3'),
  '🤫': require('../assets/audio/divers/chut.mp3'),
  '🤧': require('../assets/audio/divers/eternuement.mp3'),
};

// Lecture ponctuelle d'un effet sonore (pas en boucle, contrairement a la
// musique de fond) - se charge et se joue une seule fois.
// Vrais enregistrements vocaux (Thierry) pour les sons les plus souvent
// mal prononces par la synthese vocale generique (sons composes, voyelles
// nasales, groupes de voyelles) - prioritaires sur l'approximation
// textuelle PHONEME_SPEECH_MAP des qu'ils existent. Le reste des sons
// continue de passer par la synthese vocale (repli automatique).
const PHONEME_AUDIO = {
  ch: require('../assets/sounds/phonemes/ch.m4a'),
  gn: require('../assets/sounds/phonemes/gn.m4a'),
  ph: require('../assets/sounds/phonemes/ph.m4a'),
  qu: require('../assets/sounds/phonemes/qu.m4a'),
  gu: require('../assets/sounds/phonemes/gu.m4a'),
  an: require('../assets/sounds/phonemes/an.m4a'),
  on: require('../assets/sounds/phonemes/on.m4a'),
  in: require('../assets/sounds/phonemes/in.m4a'),
  un: require('../assets/sounds/phonemes/un.m4a'),
  oin: require('../assets/sounds/phonemes/oin.m4a'),
  ou: require('../assets/sounds/phonemes/ou.m4a'),
  oi: require('../assets/sounds/phonemes/oi.m4a'),
  eu: require('../assets/sounds/phonemes/eu.m4a'),
  au: require('../assets/sounds/phonemes/au.m4a'),
  ai: require('../assets/sounds/phonemes/ai.m4a'),
  ill: require('../assets/sounds/phonemes/ill.m4a'),
  ail: require('../assets/sounds/phonemes/ail.m4a'),
  eil: require('../assets/sounds/phonemes/eil.m4a'),
  // Consonnes isolees (remplacent l'approximation textuelle "beu/keu/..."
  // par un vrai enregistrement, la ou il existe).
  c: require('../assets/sounds/phonemes/c.m4a'),
  d: require('../assets/sounds/phonemes/d.m4a'),
  f: require('../assets/sounds/phonemes/f.m4a'),
  g: require('../assets/sounds/phonemes/g.m4a'),
  j: require('../assets/sounds/phonemes/j.m4a'),
  k: require('../assets/sounds/phonemes/k.m4a'),
  l: require('../assets/sounds/phonemes/l.m4a'),
  m: require('../assets/sounds/phonemes/m.m4a'),
  n: require('../assets/sounds/phonemes/n.m4a'),
  p: require('../assets/sounds/phonemes/p.m4a'),
  q: require('../assets/sounds/phonemes/q.m4a'),
  r: require('../assets/sounds/phonemes/r.m4a'),
  s: require('../assets/sounds/phonemes/s.m4a'),
  t: require('../assets/sounds/phonemes/t.m4a'),
  v: require('../assets/sounds/phonemes/v.m4a'),
  x: require('../assets/sounds/phonemes/x.m4a'),
  z: require('../assets/sounds/phonemes/z.m4a'),
  // Voyelles isolees.
  e: require('../assets/sounds/phonemes/e.m4a'),
  i: require('../assets/sounds/phonemes/i.m4a'),
  o: require('../assets/sounds/phonemes/o.m4a'),
  a: require('../assets/sounds/phonemes/a.m4a'),
  u: require('../assets/sounds/phonemes/u.m4a'),
  y: require('../assets/sounds/phonemes/y.m4a'),
  // Consonnes restantes.
  b: require('../assets/sounds/phonemes/b.m4a'),
  w: require('../assets/sounds/phonemes/w.m4a'),
};

// Joue un son (attend la fin de la lecture, contrairement a
// playSoundEffect qui ne fait que la lancer) - necessaire pour enchainer
// plusieurs sons a la suite dans le bon ordre (ex: fusionner deux sons).
function playSoundEffectEtAttendre(source) {
  return new Promise((resolve) => {
    if (gameVoiceMuted) { resolve(); return; }
    let regle = false;
    const terminer = (sound) => {
      if (regle) return;
      regle = true;
      if (sound) sound.unloadAsync().catch(() => {});
      resolve();
    };
    (async () => {
      try {
        const { sound } = await Audio.Sound.createAsync(source, { volume: 1.0 });
        sound.setOnPlaybackStatusUpdate((status) => {
          if (status.didJustFinish) terminer(sound);
        });
        // Filet de securite : si "didJustFinish" ne se declenche jamais
        // pour une raison quelconque (appareil lent, coupure), le son est
        // quand meme libere apres quelques secondes - sans ca, le fichier
        // audio restait charge en memoire indefiniment a chaque appel,
        // ce qui pouvait s'accumuler au fil d'une longue partie (Boule
        // qui Roule appelle cette fonction a chaque lettre attrapee) et
        // finir par faire planter l'application.
        setTimeout(() => terminer(sound), 6000);
        await sound.playAsync();
      } catch (e) {
        terminer(null);
      }
    })();
  });
}

// Point d'entree a utiliser partout ou un SON ISOLE (pas une phrase) doit
// etre prononce : utilise le vrai enregistrement s'il existe, sinon
// retombe sur la synthese vocale (avec l'approximation phonetique
// existante). Ne jamais utiliser pour des phrases/consignes completes.
async function speakPhonemeOuTexte(texte) {
  const cle = String(texte).trim().toLowerCase();
  const source = PHONEME_AUDIO[cle];
  if (source) {
    await playSoundEffectEtAttendre(source);
  } else {
    await speakSmart(texte);
  }
}

async function playSoundEffect(source) {
  if (gameVoiceMuted) return;
  try {
    const { sound } = await Audio.Sound.createAsync(source, { volume: 1.0 });
    let libere = false;
    const liberer = () => {
      if (libere) return;
      libere = true;
      sound.unloadAsync().catch(() => {});
    };
    await sound.playAsync();
    sound.setOnPlaybackStatusUpdate((status) => {
      if (status.didJustFinish) liberer();
    });
    // Meme filet de securite que playSoundEffectEtAttendre : evite un son
    // qui reste charge indefiniment si "didJustFinish" ne se declenche
    // jamais pour une raison quelconque.
    setTimeout(liberer, 8000);
  } catch (e) {}
}

async function duckBgMusicForSpeech() {
  bgMusicDucked = true;
  if (bgMusicSound) {
    try { await bgMusicSound.pauseAsync(); } catch (e) {}
  }
}

async function unduckBgMusicAfterSpeech() {
  bgMusicDucked = false;
  if (bgMusicShouldPlay && bgMusicSound) {
    try { await bgMusicSound.playAsync(); } catch (e) {}
  }
}

// A utiliser pour tout bouton "couper le son" declenche par l'enfant en
// dehors du flux normal de speakSmart : sur certains telephones, le
// callback onStopped de la synthese vocale ne se declenche pas de facon
// fiable apres un Speech.stop() manuel, ce qui laissait la musique
// d'ambiance bloquee "en sourdine" pour le reste de la session. On force
// donc explicitement la reprise plutot que de compter sur ce callback.
function stopSpeechAndUnduck() {
  Speech.stop();
  unduckBgMusicAfterSpeech();
}

// ============================================================
// Voix de la guide : plusieurs "personnalites" (hauteur + vitesse) et, en
// option, un timbre precis parmi les voix francaises du telephone. Reglage
// par appareil (AsyncStorage), applique a toute la synthese vocale.
// ============================================================
const VOIX_PRESETS = [
  { key: 'standard', e: '🙂', nom: 'Classique', desc: 'La voix d\'origine', pitch: 1.0, rateMul: 1.0 },
  { key: 'joyeuse', e: '🌞', nom: 'Joyeuse', desc: 'Pétillante, pleine d\'entrain', pitch: 1.25, rateMul: 1.1 },
  { key: 'maitresse', e: '🎓', nom: 'Maîtresse douce', desc: 'Sérieuse mais chaleureuse, claire', pitch: 1.05, rateMul: 0.95 },
  { key: 'lente', e: '🐢', nom: 'Calme et lente', desc: 'Pour les tout-petits ou les débuts', pitch: 1.0, rateMul: 0.78 },
  { key: 'conteur', e: '📖', nom: 'Conteur', desc: 'Grave, rassurante, comme une histoire', pitch: 0.8, rateMul: 0.88 },
  { key: 'lutin', e: '🧚', nom: 'Petit lutin', desc: 'Aiguë et rigolote', pitch: 1.6, rateMul: 1.1 },
  { key: 'robot', e: '🤖', nom: 'Robot rigolo', desc: 'Grave et amusante', pitch: 0.55, rateMul: 1.0 },
  { key: 'dynamique', e: '⚡', nom: 'Dynamique', desc: 'Rapide et énergique, pour les grands', pitch: 1.1, rateMul: 1.25 },
];
const CLE_VOIX = 'voix_reglages_v1';
let voixReglages = { preset: 'standard', voiceId: null };
(async () => {
  try {
    const brut = await AsyncStorage.getItem(CLE_VOIX);
    if (brut) voixReglages = { ...voixReglages, ...JSON.parse(brut) };
  } catch (e) {}
})();
async function sauverVoixReglages(patch) {
  voixReglages = { ...voixReglages, ...patch };
  try { await AsyncStorage.setItem(CLE_VOIX, JSON.stringify(voixReglages)); } catch (e) {}
}
function voixPresetCourant() {
  return VOIX_PRESETS.find((v) => v.key === voixReglages.preset) ?? VOIX_PRESETS[0];
}
const PHRASE_ECHANTILLON = 'Bonjour ! Je suis ta guide. On joue ensemble ?';

function speakSmart(text) {
  return new Promise((resolve) => {
    const raw = String(text ?? '').trim();
    if (!raw) {
      resolve();
      return;
    }
    lastSpokenText = raw;
    if (gameVoiceMuted) {
      resolve();
      return;
    }
    // Arrete systematiquement toute lecture en cours avant d'en lancer une
    // nouvelle : deux appels vocaux qui se chevauchent peuvent bloquer le
    // moteur de synthese vocale sur certains telephones.
    Speech.stop();
    duckBgMusicForSpeech();
    const clauses = raw.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [raw];
    const preset = voixPresetCourant();
    const rate = Math.min(1.5, Math.max(0.45, (raw.length > 50 ? 0.72 : 0.85) * preset.rateMul));
    let i = 0;
    function next() {
      if (i >= clauses.length) {
        unduckBgMusicAfterSpeech();
        resolve();
        return;
      }
      const clause = clauses[i].trim();
      i += 1;
      if (!clause) {
        next();
        return;
      }
      Speech.speak(clause, {
        language: 'fr-FR',
        rate,
        pitch: preset.pitch,
        ...(voixReglages.voiceId ? { voice: voixReglages.voiceId } : {}),
        onDone: next,
        onStopped: next,
        onError: next,
      });
    }
    next();
  });
}

function speak(text) {
  if (text) speakSmart(text);
}

// Enveloppe de tous les jeux : deux petites icones discretes en haut a droite.
// 🔇/🔊 coupe ou remet la voix et les sons du jeu (remis a zero a chaque
// nouveau jeu), 🎤 repete la derniere phrase dite.
function withGameControls(Game) {
  function Wrapped(props) {
    const [muted, setMuted] = useState(false);
    useEffect(() => {
      gameVoiceMuted = false;
      lastSpokenText = '';
      return () => {
        gameVoiceMuted = false;
        lastSpokenText = '';
      };
    }, []);
    const toggle = () => {
      const next = !gameVoiceMuted;
      gameVoiceMuted = next;
      setMuted(next);
      if (next) stopSpeechAndUnduck();
    };
    const replay = () => {
      if (gameVoiceMuted || !lastSpokenText) return;
      speakSmart(lastSpokenText);
    };
    const btn = { width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.65)', borderWidth: 1, borderColor: 'rgba(0,0,0,0.15)', alignItems: 'center', justifyContent: 'center' };
    return (
      <View style={{ flex: 1 }}>
        <Game {...props} />
        <View pointerEvents="box-none" style={{ position: 'absolute', top: Platform.OS === 'ios' ? 52 : 30, right: 8, flexDirection: 'row', gap: 8, opacity: 0.8 }}>
          <Pressable onPress={replay} style={[btn, muted ? { opacity: 0.4 } : null]} hitSlop={6}>
            <Text style={{ fontSize: 16 }}>🎤</Text>
          </Pressable>
          <Pressable onPress={toggle} style={btn} hitSlop={6}>
            <Text style={{ fontSize: 16 }}>{muted ? '🔇' : '🔊'}</Text>
          </Pressable>
        </View>
      </View>
    );
  }
  return Wrapped;
}
const GAME_WRAPPED = {};
function gw(Game) {
  const k = Game.name || String(Game);
  if (!GAME_WRAPPED[k]) GAME_WRAPPED[k] = withGameControls(Game);
  return GAME_WRAPPED[k];
}

// Diagnostic du son (reglages parentaux) : les erreurs audio sont d'habitude
// avalees en silence ; ici on les affiche pour comprendre pourquoi un
// telephone n'a ni musique ni voix.
async function diagnosticSon() {
  const lignes = [];
  try {
    const voix = await Speech.getAvailableVoicesAsync();
    const fr = (voix || []).filter((v) => String(v.language || '').toLowerCase().startsWith('fr'));
    lignes.push(`Voix : ${(voix || []).length} au total, ${fr.length} en français`);
  } catch (e) {
    lignes.push(`Voix : erreur (${e?.message ?? e})`);
  }
  try {
    await Audio.setAudioModeAsync({ playsInSilentModeIOS: true, staysActiveInBackground: false, shouldDuckAndroid: true });
    const { sound } = await Audio.Sound.createAsync(MUSIC_TRACKS[DEFAULT_MUSIC_KEY].file, { volume: 1.0 });
    await sound.playAsync();
    await new Promise((r) => setTimeout(r, 1200));
    const st = await sound.getStatusAsync();
    lignes.push(`Musique : ${st.isLoaded ? (st.isPlaying ? 'lecture OK' : 'chargée mais ne joue pas') : 'non chargée'}`);
    try { await sound.stopAsync(); await sound.unloadAsync(); } catch (e) {}
  } catch (e) {
    lignes.push(`Musique : erreur (${e?.message ?? e})`);
  }
  await new Promise((resolve) => {
    let demarre = false;
    const fin = setTimeout(() => { lignes.push(`Voix lue : ${demarre ? 'démarrée' : 'rien ne démarre'}`); resolve(); }, 3500);
    try {
      Speech.speak('Test du son', {
        language: 'fr-FR',
        onStart: () => { demarre = true; },
        onDone: () => { clearTimeout(fin); lignes.push('Voix lue : OK'); resolve(); },
        onError: (er) => { clearTimeout(fin); lignes.push(`Voix lue : erreur (${er?.message ?? er})`); resolve(); },
      });
    } catch (e) {
      clearTimeout(fin);
      lignes.push(`Voix lue : erreur (${e?.message ?? e})`);
      resolve();
    }
  });
  Alert.alert('Test du son', lignes.join('\n'));
}

function SessionEndScreen({ profil, summary, navigation, timeUp, onContinue }) {
  const fiche = summary?.ficheAnimal;

  // Explication parlee de la raison de la montee (ou non), puisque l'enfant
  // ne sait pas lire - toujours un message adapte, jamais juste "Bravo".
  useEffect(() => {
    const messages = {
      parfait_rapide: `Bravo ${speechFriendlyName(profil.prenom)} ! Tu as tout bon et tu as été rapide, tu montes de niveau !`,
      parfait_lent: `Bravo ${speechFriendlyName(profil.prenom)}, tu as tout bon ! Essaie d'être un peu plus rapide la prochaine fois pour monter de niveau.`,
      erreurs_beaucoup: `Ce n'était pas facile cette fois, ${speechFriendlyName(profil.prenom)}. On redescend un peu pour s'entraîner, tu vas y arriver !`,
      erreurs_quelques: `Pas mal du tout ${speechFriendlyName(profil.prenom)} ! Encore un petit effort et tu vas monter de niveau.`,
      echec_protege: `Ce n'était pas facile cette fois, ${speechFriendlyName(profil.prenom)}, mais tu restes à ce niveau pour t'entraîner encore un peu. Tu vas y arriver !`,
      encore_un_effort: `Bravo ${speechFriendlyName(profil.prenom)}, tu as trouvé toutes les paires ! Encore une réussite comme ça et tu montes de niveau !`,
    };
    const message = summary?.raison ? messages[summary.raison] : null;

    // Enchaine : d'abord le message d'encouragement, puis, si un nouvel
    // avatar vient d'etre debloque, son nom et sa petite histoire en
    // autoplay complet (aucune action requise de l'enfant).
    // Protege par un try/catch : cet enchainement ne doit JAMAIS faire
    // planter l'ecran de fin de session, quoi qu'il arrive.
    (async () => {
      try {
        if (message) await speakSmart(message);
        if (summary?.rankChanged && fiche) {
          const displayName = fiche.nom_affiche || avatarChainAt(summary.newRank).name;
          const histoire = phraseHistoireAnimal(fiche);
          await speakSmart(histoire ? `${displayName}. ${histoire}` : displayName);
        }
        // Jeu bonus de zone : annonce des 40% (et jusqu'a 79%), celebration
        // specifique au moment ou il vient tout juste de se debloquer (80%).
        const bz = summary?.bonusZone;
        if (bz?.competence) {
          if (bz.unlocked) {
            await speakSmart('Bravo ! Tu viens de débloquer un nouveau jeu bonus, va vite le découvrir sur la carte !');
          } else if (!bz.dejaDebloque && bz.percent >= 0.4) {
            await speakSmart('Continue comme ça, un nouveau jeu va bientôt se débloquer !');
          }
        }
      } catch (e) {
        // Non bloquant : l'ecran de fin de session reste utilisable meme
        // si l'annonce vocale a echoue pour une raison imprevue.
      }
    })();

    if (summary?.direction === 'up') {
      fetchMemosConfig(profil.famille_id).then((cfg) => {
        maybePlayMemo(cfg, 'encouragement_fin');
      });
      // Previent la carte qu'il faudra feter ca au retour, meme si on
      // traverse plusieurs ecrans avant d'y arriver.
      pendingCelebration = `Bravo ${speechFriendlyName(profil.prenom)} ! Tu progresses très bien !`;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <ScrollView contentContainerStyle={styles.endScroll}>
      <BouncingWrap><Noisette size={72} /></BouncingWrap>
      <Text style={{ fontSize: 32, marginBottom: 4 }}>🌟</Text>
      <Text style={styles.endTitle}>Bravo {profil.prenom} !</Text>
      {summary?.newRung != null && (
        <Text style={styles.endText}>
          Niveau atteint : {rungLabel(summary.newRung)}
          {summary.direction === 'up' ? ' 🎉' : ''}
        </Text>
      )}
      {summary?.raison && (
        <Pressable
          style={styles.listenButton}
          onPress={() => {
            const messages = {
              parfait_rapide: `Bravo ${speechFriendlyName(profil.prenom)} ! Tu as tout bon et tu as été rapide, tu montes de niveau !`,
              parfait_lent: `Bravo ${speechFriendlyName(profil.prenom)}, tu as tout bon ! Essaie d'être un peu plus rapide la prochaine fois pour monter de niveau.`,
              erreurs_beaucoup: `Ce n'était pas facile cette fois, ${speechFriendlyName(profil.prenom)}. On redescend un peu pour s'entraîner, tu vas y arriver !`,
              erreurs_quelques: `Pas mal du tout ${speechFriendlyName(profil.prenom)} ! Encore un petit effort et tu vas monter de niveau.`,
      echec_protege: `Ce n'était pas facile cette fois, ${speechFriendlyName(profil.prenom)}, mais tu restes à ce niveau pour t'entraîner encore un peu. Tu vas y arriver !`,
              encore_un_effort: `Bravo ${speechFriendlyName(profil.prenom)}, tu as trouvé toutes les paires ! Encore une réussite comme ça et tu montes de niveau !`,
            };
            speakSmart(messages[summary.raison]);
          }}
        >
          <Text style={styles.listenText}>🎤 Réécouter</Text>
        </Pressable>
      )}
      {timeUp && (
        <View style={styles.timeUpBox}>
          <Text style={styles.timeUpText}>
            ⏳ Le temps de jeu du jour est terminé. À demain pour une nouvelle aventure !
          </Text>
        </View>
      )}

      {summary?.rankChanged && (
        <PopIn delay={150} style={styles.rankUpBox}>
          <Text style={styles.rankUpTitle}>Nouvel avatar débloqué !</Text>
          <Image
            source={AVATAR_IMAGES[avatarChainAt(summary.newRank).code]}
            style={styles.rankUpPhoto}
            resizeMode="cover"
          />
          <Text style={styles.rankUpAvatar}>
            {fiche?.nom_affiche || avatarChainAt(summary.newRank).name}
          </Text>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
            <Pressable
              style={styles.listenButton}
              onPress={() => {
                const displayName = fiche?.nom_affiche || avatarChainAt(summary.newRank).name;
                const histoire = phraseHistoireAnimal(fiche);
                speakSmart(histoire ? `${displayName}. ${histoire}` : displayName);
              }}
            >
              <Text style={styles.listenText}>🎤 Réécouter</Text>
            </Pressable>
            <Pressable style={styles.listenButton} onPress={stopSpeechAndUnduck}>
              <Text style={styles.listenText}>🔇 Couper le son</Text>
            </Pressable>
          </View>
        </PopIn>
      )}

      {summary?.reward && (
        <PopIn delay={500} style={styles.rewardBox}>
          <Text style={styles.rewardTitle}>🎁 Une récompense t'attend !</Text>
          {summary.reward.description ? (
            <Text style={styles.rewardText}>{summary.reward.description}</Text>
          ) : null}
        </PopIn>
      )}

      {onContinue ? (
        <Pressable style={styles.button} onPress={onContinue}>
          <Text style={styles.buttonText}>
            {summary.direction === 'up' ? '▶️ Continuer' : '🔄 Recommencer'}
          </Text>
        </Pressable>
      ) : (
        <Pressable style={styles.button} onPress={() => navigation.goBack()}>
          <Text style={styles.buttonText}>
            Retour à la carte
          </Text>
        </Pressable>
      )}
    </ScrollView>
  );
}

// ============================================================
// Moteur générique : question à choix (Sons Magiques + Pommes de Luma)
// ============================================================
// Carte de l'Europe (source Wikipedia, licence libre) decoupee pour le
// defi "place le pays sur la carte" apres une bonne reponse sur un drapeau.
const CARTE_EUROPE = require('../assets/carte-europe.jpg');
const EUROPE_COUNTRY_COORDS = {
  "France": [0.40, 0.48], "Espagne": [0.32, 0.62], "Italie": [0.43, 0.58],
  "Allemagne": [0.45, 0.33], "Royaume-Uni": [0.36, 0.30], "Portugal": [0.29, 0.62],
  "Belgique": [0.41, 0.36], "Pays-Bas": [0.42, 0.31], "Suisse": [0.42, 0.45],
  "Autriche": [0.47, 0.42], "Pologne": [0.50, 0.29], "Suède": [0.49, 0.13],
  "Norvège": [0.45, 0.10], "Danemark": [0.45, 0.24], "Finlande": [0.56, 0.08],
  "Grèce": [0.51, 0.68], "Ukraine": [0.60, 0.36], "Roumanie": [0.55, 0.47],
  "Hongrie": [0.51, 0.42], "République Tchèque": [0.47, 0.35], "Irlande": [0.30, 0.31],
  // Ajoutes pour les zones regionales (Variante 2) - positions estimees,
  // A VALIDER visuellement sur la vraie carte avant mise en prod (meme
  // lecon que la premiere version de la carte Europe, retiree pour
  // imprecision).
  "Luxembourg": [0.42, 0.38], "Estonie": [0.57, 0.20], "Lettonie": [0.56, 0.23],
  "Lituanie": [0.54, 0.26], "Slovénie": [0.47, 0.48], "Croatie": [0.49, 0.52],
  "Bosnie-Herzégovine": [0.50, 0.55], "Serbie": [0.53, 0.53], "Monténégro": [0.51, 0.58],
  "Albanie": [0.51, 0.62], "Macédoine du Nord": [0.53, 0.63], "Bulgarie": [0.55, 0.60],
};

const EUROPE_FLAGS = {
  "France": "🇫🇷", "Espagne": "🇪🇸", "Italie": "🇮🇹", "Allemagne": "🇩🇪",
  "Royaume-Uni": "🇬🇧", "Portugal": "🇵🇹", "Belgique": "🇧🇪", "Pays-Bas": "🇳🇱",
  "Suisse": "🇨🇭", "Autriche": "🇦🇹", "Pologne": "🇵🇱", "Suède": "🇸🇪",
  "Norvège": "🇳🇴", "Danemark": "🇩🇰", "Finlande": "🇫🇮", "Grèce": "🇬🇷",
  "Ukraine": "🇺🇦", "Roumanie": "🇷🇴", "Hongrie": "🇭🇺", "République Tchèque": "🇨🇿",
  "Irlande": "🇮🇪", "Luxembourg": "🇱🇺", "Estonie": "🇪🇪", "Lettonie": "🇱🇻",
  "Lituanie": "🇱🇹", "Slovénie": "🇸🇮", "Croatie": "🇭🇷", "Bosnie-Herzégovine": "🇧🇦",
  "Serbie": "🇷🇸", "Monténégro": "🇲🇪", "Albanie": "🇦🇱", "Macédoine du Nord": "🇲🇰",
  "Bulgarie": "🇧🇬",
};

// Zones regionales validees pour la Variante 2 (tap approximatif sur la
// zone, puis zoom, puis pays presentes un par un avec collection de
// drapeaux). "Europe latine elargie" n'est pas incluse : ses pays sont
// trop eparpilles geographiquement pour qu'un seul tap de zone ait un
// sens (a repenser separement si besoin).
const EUROPE_ZONES = [
  { key: 'benelux', nom: 'le Benelux', nomSpeak: 'Retrouve les pays du Benelux !', centre: [0.415, 0.34], rayon: 0.09, pays: ['Belgique', 'Pays-Bas', 'Luxembourg'] },
  { key: 'scandinaves', nom: 'les pays scandinaves', nomSpeak: 'Retrouve les pays scandinaves !', centre: [0.49, 0.11], rayon: 0.13, pays: ['Suède', 'Norvège', 'Danemark', 'Finlande'] },
  { key: 'baltes', nom: 'les pays baltes', nomSpeak: 'Retrouve les pays baltes !', centre: [0.556, 0.23], rayon: 0.09, pays: ['Estonie', 'Lettonie', 'Lituanie'] },
  { key: 'iberique', nom: 'la péninsule ibérique', nomSpeak: 'Retrouve les pays de la péninsule ibérique !', centre: [0.305, 0.62], rayon: 0.10, pays: ['Espagne', 'Portugal'] },
  { key: 'iles_britanniques', nom: 'les îles britanniques', nomSpeak: 'Retrouve les îles britanniques !', centre: [0.33, 0.305], rayon: 0.09, pays: ['Royaume-Uni', 'Irlande'] },
  { key: 'balkans', nom: 'les Balkans', nomSpeak: 'Retrouve les pays des Balkans !', centre: [0.52, 0.57], rayon: 0.15, pays: ['Croatie', 'Bosnie-Herzégovine', 'Serbie', 'Monténégro', 'Albanie', 'Macédoine du Nord', 'Bulgarie'] },
];

// ============================================================
// Variante 2 : tap sur une zone regionale, zoom, puis chaque pays de la
// zone est presente un par un (touche-le sur la carte). Chaque pays
// trouve affiche son drapeau directement sur la carte -> collection
// visuelle qui se construit au fil du jeu.
// ============================================================
function EuropeZoneChallenge({ zone, onBack }) {
  const [phase, setPhase] = useState('zone'); // 'zone' -> 'pays'
  const [zoneTap, setZoneTap] = useState(null);
  const [found, setFound] = useState([]); // [{ pays, x, y }]
  const [tap, setTap] = useState(null);
  const [imgSize, setImgSize] = useState({ width: 1, height: 1 });

  useEffect(() => {
    speakSmart(zone.nomSpeak + ' Touche la zone sur la carte.');
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE).catch(() => {});
    return () => {
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
    };
  }, []);

  const remaining = zone.pays.filter((p) => !found.some((f) => f.pays === p));
  const currentPays = remaining[0];
  const done = phase === 'pays' && remaining.length === 0;

  useEffect(() => {
    if (phase === 'pays' && currentPays) {
      speakSmart(`Touche ${currentPays}.`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, currentPays]);

  useEffect(() => {
    if (done) {
      speakSmart(`Bravo ! Tu as trouvé tous les pays de ${zone.nom} !`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);

  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const hauteurDisponible = screenHeight - 120;
  const largeurMax = screenWidth - 16;
  const largeurSelonHauteur = hauteurDisponible * (540 / 300);
  const mapWidth = Math.max(200, Math.min(largeurMax, largeurSelonHauteur, 900));
  const mapHeight = mapWidth * (300 / 540);

  const zoomScale = 2.3;
  const innerWidth = mapWidth * zoomScale;
  const innerHeight = mapHeight * zoomScale;
  const offsetLeft = -zone.centre[0] * innerWidth + mapWidth / 2;
  const offsetTop = -zone.centre[1] * innerHeight + mapHeight / 2;

  function handleZoneTap(evt) {
    if (zoneTap) return;
    const { locationX, locationY } = evt.nativeEvent;
    const px = locationX / imgSize.width;
    const py = locationY / imgSize.height;
    const d = Math.hypot(px - zone.centre[0], py - zone.centre[1]);
    const ok = d <= zone.rayon;
    setZoneTap({ px, py, ok });
    if (ok) {
      speakSmart('Bravo ! On zoome...');
      setTimeout(() => setPhase('pays'), 1300);
    } else {
      speakSmart('Pas tout à fait, essaie encore.');
      setTimeout(() => setZoneTap(null), 900);
    }
  }

  function handleCountryTap(evt) {
    if (tap || !currentPays) return;
    const { locationX, locationY } = evt.nativeEvent;
    // Coordonnees relatives au contenu agrandi (innerWidth/innerHeight).
    const innerX = locationX - offsetLeft;
    const innerY = locationY - offsetTop;
    const px = innerX / innerWidth;
    const py = innerY / innerHeight;
    const cible = EUROPE_COUNTRY_COORDS[currentPays];
    const d = cible ? Math.hypot(px - cible[0], py - cible[1]) : Infinity;
    const ok = d <= 0.11;
    setTap({ px, py, ok });
    if (ok) {
      speakSmart(`Bravo, voici ${currentPays} !`);
      setTimeout(() => {
        setFound((f) => [...f, { pays: currentPays, x: cible[0], y: cible[1] }]);
        setTap(null);
      }, 1300);
    } else {
      speakSmart('Pas tout à fait, essaie encore.');
      setTimeout(() => setTap(null), 900);
    }
  }

  if (done) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20 }}>
        <Text style={{ fontSize: 22, fontWeight: '800', color: colors.mossDeep, textAlign: 'center' }}>
          Bravo ! Tu as trouvé tous les pays de {zone.nom} !
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', marginTop: 18, gap: 12 }}>
          {found.map((f) => (
            <Text key={f.pays} style={{ fontSize: 32 }}>{EUROPE_FLAGS[f.pays] ?? '🏳️'}</Text>
          ))}
        </View>
        <Pressable style={[styles.button, { marginTop: 24 }]} onPress={onBack}>
          <Text style={styles.buttonText}>‹ Retour aux zones</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 8 }}>
      <Text style={{ fontSize: 16, fontWeight: '800', color: colors.mossDeep, textAlign: 'center', marginBottom: 6 }}>
        {phase === 'zone' ? `Touche la zone : ${zone.nom}` : `Touche : ${currentPays} ${EUROPE_FLAGS[currentPays] ?? ''}`}
      </Text>
      <Pressable
        style={[styles.listenButton, { marginBottom: 8 }]}
        onPress={() => speakSmart(phase === 'zone' ? zone.nomSpeak : `Touche ${currentPays}.`)}
      >
        <Text style={styles.listenText}>🎤 Écouter</Text>
      </Pressable>

      {phase === 'zone' ? (
        <Pressable
          onPress={handleZoneTap}
          onLayout={(e) => setImgSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
        >
          <Image source={CARTE_EUROPE} style={{ width: mapWidth, height: mapHeight, borderRadius: 12 }} resizeMode="contain" />
          {zoneTap && (
            <View
              pointerEvents="none"
              style={{
                position: 'absolute', left: zoneTap.px * mapWidth - 18, top: zoneTap.py * mapHeight - 18,
                width: 36, height: 36, borderRadius: 18,
                backgroundColor: zoneTap.ok ? 'rgba(76,175,80,0.75)' : 'rgba(229,83,61,0.75)',
                borderWidth: 2, borderColor: 'white',
              }}
            />
          )}
        </Pressable>
      ) : (
        <View style={{ width: mapWidth, height: mapHeight, overflow: 'hidden', borderRadius: 12 }}>
          <Pressable
            onPress={handleCountryTap}
            style={{ position: 'absolute', left: offsetLeft, top: offsetTop, width: innerWidth, height: innerHeight }}
          >
            <Image source={CARTE_EUROPE} style={{ width: innerWidth, height: innerHeight }} resizeMode="contain" />
            {found.map((f) => (
              <View
                key={f.pays}
                pointerEvents="none"
                style={{ position: 'absolute', left: f.x * innerWidth - 16, top: f.y * innerHeight - 16, alignItems: 'center' }}
              >
                <Text style={{ fontSize: 26 }}>{EUROPE_FLAGS[f.pays] ?? '🏳️'}</Text>
              </View>
            ))}
            {tap && (
              <View
                pointerEvents="none"
                style={{
                  position: 'absolute', left: tap.px * innerWidth - 14, top: tap.py * innerHeight - 14,
                  width: 28, height: 28, borderRadius: 14,
                  backgroundColor: tap.ok ? 'rgba(76,175,80,0.75)' : 'rgba(229,83,61,0.75)',
                  borderWidth: 2, borderColor: 'white',
                }}
              />
            )}
          </Pressable>
        </View>
      )}

      {phase === 'pays' && (
        <Text style={{ marginTop: 8, color: colors.ink, opacity: 0.6 }}>
          {found.length}/{zone.pays.length} trouvés
        </Text>
      )}
      <Pressable style={{ marginTop: 10 }} onPress={onBack}>
        <Text style={{ color: colors.ink, opacity: 0.5 }}>‹ Abandonner et revenir aux zones</Text>
      </Pressable>
    </View>
  );
}


// Defi bonus : apres avoir trouve le bon pays via son drapeau, l'enfant doit
// le retrouver sur la carte. On cherche le pays le plus proche du point
// touche plutot que d'exiger un contour exact (bien plus tolerant pour un
// enfant qui vise a peu pres juste).
function EuropeMapChallenge({ pays, onResult }) {
  const [tap, setTap] = useState(null);
  const [imgSize, setImgSize] = useState({ width: 1, height: 1 });
  const [isLandscape, setIsLandscape] = useState(false);

  useEffect(() => {
    speakSmart(`Bravo ! Maintenant, touche l'endroit où se trouve ${pays} sur la carte.`);
    // La carte est plus large que haute : passer temporairement en paysage
    // donne beaucoup plus de place pour toucher precisement les petits pays.
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE)
      .then(() => setIsLandscape(true))
      .catch(() => setIsLandscape(false));
    return () => {
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
    };
  }, []);

  function handlePress(evt) {
    if (tap) return; // une seule tentative
    const { locationX, locationY } = evt.nativeEvent;
    const px = locationX / imgSize.width;
    const py = locationY / imgSize.height;
    const cible = EUROPE_COUNTRY_COORDS[pays];
    // Tolerance generreuse autour du pays demande : on ne compare plus au
    // pays le plus proche parmi tous (trop severe quand des petits pays
    // sont serres les uns contre les autres), on verifie juste si le tap
    // tombe raisonnablement pres de LA bonne reponse.
    const distance = cible ? Math.hypot(px - cible[0], py - cible[1]) : Infinity;
    const TOLERANCE = 0.10;
    const correct = distance <= TOLERANCE;
    setTap({ px, py, correct });
    speakSmart(correct ? 'Bravo, bien joué !' : `Pas tout à fait, ${pays} était ici.`);
    setTimeout(() => onResult(correct), 1600);
  }

  // Carte agrandie au maximum de l'espace disponible (largeur ET hauteur,
  // car en paysage c'est la hauteur qui devient la contrainte principale).
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const hauteurDisponible = screenHeight - 130; // marge pour le titre et les bords
  const largeurMax = screenWidth - 16;
  const largeurSelonHauteur = hauteurDisponible * (540 / 300);
  const mapWidth = Math.max(200, Math.min(largeurMax, largeurSelonHauteur, 900));
  const mapHeight = mapWidth * (300 / 540);

  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 12 }}>
      <Text style={{ fontSize: 18, fontWeight: '800', color: colors.mossDeep, textAlign: 'center', marginBottom: 10 }}>
        Touche {pays} sur la carte !
      </Text>
      <Pressable onPress={handlePress} onLayout={(e) => setImgSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
        <Image source={CARTE_EUROPE} style={{ width: mapWidth, height: mapHeight, borderRadius: 12 }} resizeMode="contain" />
        {tap && (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute', left: tap.px * mapWidth - 12, top: tap.py * mapHeight - 12,
              width: 24, height: 24, borderRadius: 12,
              backgroundColor: tap.correct ? 'rgba(76,175,80,0.85)' : 'rgba(229,83,61,0.85)',
              borderWidth: 2, borderColor: 'white',
            }}
          />
        )}
        {tap && !tap.correct && EUROPE_COUNTRY_COORDS[pays] && (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: EUROPE_COUNTRY_COORDS[pays][0] * mapWidth - 14,
              top: EUROPE_COUNTRY_COORDS[pays][1] * mapHeight - 14,
              width: 28, height: 28, borderRadius: 14,
              backgroundColor: 'rgba(76,175,80,0.85)',
              borderWidth: 2, borderColor: 'white',
              alignItems: 'center', justifyContent: 'center',
            }}
          >
            <Text style={{ fontSize: 14 }}>✓</Text>
          </View>
        )}
      </Pressable>
    </View>
  );
}

function ChoiceGameScreen({ route, navigation, jeuCode, jeuTitre, buildPrompt, Character, maxRung, themeFilter, singleLineOptions, uniformOptions, forcedStartRung, customVisual, onRequestRecalibrate }) {
  useEffect(() => { stopBgMusic(); }, []); // pas de musique pendant les jeux, pour la concentration

  const { profil } = route.params;
  const [loading, setLoading] = useState(true);
  const [noContent, setNoContent] = useState(false);
  const [miniJeuId, setMiniJeuId] = useState(null);
  const [rung, setRung] = useState(() => rungFromGradeAndPalier(profil.niveau_defaut, 1));
  const toastNiveau = useNiveauSuperieurDetector(rung, miniJeuId, profil.id);
  const [round, setRound] = useState(1);
  const [promptData, setPromptData] = useState(null);
  const [optionsOrder, setOptionsOrder] = useState([]);
  const [answered, setAnswered] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [sessionDone, setSessionDone] = useState(false);
  const [sessionSummary, setSessionSummary] = useState(null);
  const errorsThisRound = useRef(0);
  const errorsTotal = useRef(0);
  const shownIds = useRef(new Set());
  const shownAnswers = useRef(new Set());
  const startedAt = useRef(Date.now());
  const memosConfig = useRef(null);
  const roundStartedAt = useRef(Date.now());
  const recentRounds = useRef([]); // fenetre glissante des 4 dernieres manches
  const attentionChosenOnce = useRef(false);
  const [showSafetyCheck, setShowSafetyCheck] = useState(false);
  const [forcedPause, setForcedPause] = useState(false);
  // Petit repere visuel discret : nombre de bonnes reponses d'affilee sans
  // erreur dans la session en cours (remis a zero a la moindre erreur).
  const [perfectStreak, setPerfectStreak] = useState(0);
  const [showConfetti, setShowConfetti] = useState(false);
  const [mapChallenge, setMapChallenge] = useState(null); // pays a placer sur la carte, ou null
  const pendingNextRung = useRef(null);
  // Enchainement automatique au niveau suivant en cas de reussite, sans
  // repasser par la carte - mais on verifie quand meme le temps restant
  // avant chaque enchainement pour ne jamais le contourner completement.
  const [transitioning, setTransitioning] = useState(null); // message a afficher, ou null
  const { extraMinutesGranted } = useContext(ExtraTimeContext);
  const { baseRemaining } = useTimeBudget(profil);
  const liveRemaining = useLiveCountdown(baseRemaining);
  const effectiveRemainingIci = baseRemaining != null ? liveRemaining + extraMinutesGranted * 60 : null;
  const limiteAtteinteIci = effectiveRemainingIci != null && effectiveRemainingIci <= 0;

  useEffect(() => {
    fetchMemosConfig(profil.famille_id).then((cfg) => { memosConfig.current = cfg; });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profil.famille_id]);

  // Ne lit a voix haute AUTOMATIQUEMENT que lorsque c'est indispensable
  // (aucune image ne permet de deviner la consigne autrement). Sinon,
  // la voix reste disponible a la demande via le bouton micro.
  useEffect(() => {
    if (!promptData || !promptData.mandatorySpeak) return;
    let cancelled = false;
    // Si un vrai bruit d'animal existe pour cette manche, on le joue a la
    // place de la devinette parlee - bien plus parlant pour un enfant qui
    // ne lit pas encore, et plus fidele que decrire le son avec des mots.
    if (promptData.soundEffect) {
      (async () => {
        if (cancelled) return;
        await speakSmart(promptData.promptText);
        if (cancelled) return;
        await playSoundEffect(promptData.soundEffect);
      })();
      return () => { cancelled = true; Speech.stop(); };
    }
    const parts = [promptData.promptText, ...(Array.isArray(promptData.speak) ? promptData.speak : [promptData.speak])].filter(Boolean);
    (async () => {
      for (const part of parts) {
        if (cancelled) return;
        await speakPhonemeOuTexte(part);
      }
    })();
    return () => {
      cancelled = true;
      Speech.stop();
    };
  }, [promptData]);

  const loadRound = useCallback(async (jeuId, niveau, palierValue) => {
    setLoading(true);
    setFeedback(null);
    setAnswered(null);
    setNoContent(false);
    errorsThisRound.current = 0;

    async function fetchWithFilter(withPalier) {
      let query = supabase
        .from('contenu_mini_jeu')
        .select('id, donnees')
        .eq('mini_jeu_id', jeuId)
        .eq('niveau', niveau)
        .eq('actif', true);
      if (withPalier) query = query.eq('palier', palierValue);
      if (themeFilter) {
        query = query.eq(`donnees->>${themeFilter.field}`, themeFilter.value);
      }
      const { data } = await query.limit(60);
      return data ?? [];
    }

    // On cherche d'abord dans le palier exact ; si un theme choisi par
    // l'enfant (ex: animaux, monuments) n'a pas encore assez de contenu a
    // ce niveau precis, on elargit a tout le niveau plutot que de rester
    // bloque sur un ecran vide.
    let data = await fetchWithFilter(true);
    if (data.length === 0) {
      data = await fetchWithFilter(false);
    }

    // Evite de repeter un element deja vu dans CETTE session (par ligne de
    // contenu ET par reponse - deux lignes differentes en base peuvent
    // donner exactement la meme question, ex: meme pays via drapeau et via
    // capitale) ; si le stock est epuise, on autorise de nouveau les
    // repetitions plutot que de rester bloque.
    let pool = data
      .filter((r) => !shownIds.current.has(r.id))
      .filter((r) => {
        const rep = buildPrompt(r.donnees)?.correct;
        return rep === undefined || !shownAnswers.current.has(String(rep));
      });
    if (pool.length === 0) {
      pool = data.filter((r) => !shownIds.current.has(r.id));
    }
    if (pool.length === 0) {
      shownIds.current.clear();
      shownAnswers.current.clear();
      pool = data;
    }
    const pick = pool[Math.floor(Math.random() * pool.length)] ?? data[0];
    if (!pick) {
      setLoading(false);
      setNoContent(true);
      return;
    }
    shownIds.current.add(pick.id);
    const prompt = buildPrompt(pick.donnees);
    if (prompt?.correct !== undefined) shownAnswers.current.add(String(prompt.correct));
    setPromptData(prompt);
    setOptionsOrder(shuffle(prompt.options));
    setLoading(false);
    roundStartedAt.current = Date.now();
  }, []);

  // Recupere le jeu et le cran de difficulte sauvegarde, puis lance la
  // premiere manche avec ce cran precis (fixe pour toute la session).
  useEffect(() => {
    (async () => {
      const { data: jeu } = await supabase
        .from('mini_jeux')
        .select('id')
        .eq('code', jeuCode)
        .single();
      if (!jeu) return;
      setMiniJeuId(jeu.id);

      const { data: prog } = await supabase
        .from('progression')
        .select('palier_actuel')
        .eq('profil_id', profil.id)
        .eq('mini_jeu_id', jeu.id)
        .maybeSingle();

      // Priorite : progression deja sauvegardee > resultat d'un calibrage
      // initial (si fourni par l'ecran appelant) > niveau scolaire par defaut.
      const rawStartRung = prog?.palier_actuel ?? forcedStartRung ?? rungFromGradeAndPalier(profil.niveau_defaut, 1);
      const startRung = maxRung ? Math.min(rawStartRung, maxRung) : rawStartRung;
      setRung(startRung);
      const { niveau, palier: palierValue } = gradeAndPalierFromRung(rungWithSessionRamp(startRung, 1, TOTAL_ROUNDS, maxRung));
      loadRound(jeu.id, niveau, palierValue);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profil.id]);

  function speak(text) {
    if (text) speakPhonemeOuTexte(text);
  }

  async function finishSession() {
    if (!miniJeuId) return;
    const durationSeconds = Math.round((Date.now() - startedAt.current) / 1000);
    const summary = await completeSession({
      profil, miniJeuId, currentRung: rung, maxRung,
      erreursTotal: errorsTotal.current,
      dureeSecondes: durationSeconds,
      totalRounds: TOTAL_ROUNDS,
      startedAt: startedAt.current,
      tempsMoyenParManche: Math.round(durationSeconds / TOTAL_ROUNDS),
    });

    // Reussite ET du temps de jeu restant : on propose de continuer sur le
    // niveau suivant sans repasser par la carte - mais c'est desormais
    // l'enfant qui choisit, via un bouton "Continuer", plutot qu'un
    // enchainement automatique impose.
    if (summary.direction === 'up' && !limiteAtteinteIci) {
      const messages = [
        `Bravo ${speechFriendlyName(profil.prenom)}, niveau suivant ! Touche le bouton pour continuer.`,
        `Excellent ${speechFriendlyName(profil.prenom)} ! Touche continuer si tu veux jouer encore.`,
        `Trop fort ${speechFriendlyName(profil.prenom)} ! Appuie sur continuer pour la suite.`,
      ];
      const msg = messages[Math.floor(Math.random() * messages.length)];
      setTransitioning(msg);
      speakSmart(msg);
      pendingNextRung.current = summary.newRung;
      return;
    }

    // Meme sans montee de niveau (echec ou stagnation), on garde la
    // possibilite de reprendre directement au meme niveau sans repasser
    // par la carte, tant qu'il reste du temps de jeu.
    pendingNextRung.current = summary.newRung;
    setSessionSummary(summary);
    setSessionDone(true);
  }

  function proceedToNextLevel() {
    const newRung = pendingNextRung.current;
    setTransitioning(null);
    setSessionDone(false); // sinon l'ecran de fin reste bloque a l'affichage pour toujours
    errorsTotal.current = 0;
    recentRounds.current = [];
    attentionChosenOnce.current = false;
    setPerfectStreak(0);
    startedAt.current = Date.now();
    setRung(newRung);
    setRound(1);
    const { niveau, palier } = gradeAndPalierFromRung(rungWithSessionRamp(newRung, 1, TOTAL_ROUNDS, maxRung));
    loadRound(miniJeuId, niveau, palier);
  }

  function onOptionPress(value) {
    if (!promptData || answered !== null || showSafetyCheck || forcedPause) return;
    const isCorrect = reponsesEquivalentes(value, promptData.correct);
    const secondesEcoulees = (Date.now() - roundStartedAt.current) / 1000;
    setAnswered(value);

    if (isCorrect) {
      recentRounds.current = [...recentRounds.current, { wrong: false, fast: false }].slice(-4);
      setPerfectStreak((s) => s + 1);
      setFeedback('Bravo !');
      setShowConfetti(true);
      setTimeout(() => setShowConfetti(false), 800);
      maybePlayMemo(memosConfig.current, 'bonne_reponse');
      maybeSpeakMidSessionEncouragement(round);

      setTimeout(async () => {
        if (round >= TOTAL_ROUNDS) {
          await finishSession();
        } else {
          setRound((r) => r + 1);
          const { niveau, palier } = gradeAndPalierFromRung(rungWithSessionRamp(rung, round + 1, TOTAL_ROUNDS, maxRung));
          loadRound(miniJeuId, niveau, palier);
        }
      }, 700);
    } else {
      errorsThisRound.current += 1;
      errorsTotal.current += 1;
      setFeedback('Essaie encore !');
      maybePlayMemo(memosConfig.current, 'mauvaise_reponse');

      // Pour les manches de comprehension (texte a lire) : on ne donne
      // jamais la reponse d'emblee dans l'histoire (l'enfant doit d'abord
      // comprendre par lui-meme), mais un indice l'invite a relire des la
      // premiere erreur, plutot que de le laisser bloque - retour de
      // Thierry, option "comprendre d'abord, indice si besoin".
      if (promptData?.texteAffiche && errorsThisRound.current === 1) {
        setTimeout(() => {
          speakSmart('Indice : réécoute bien l\'histoire, la réponse s\'y trouve.');
        }, 400);
      }

      // Fenetre glissante des 4 dernieres manches : on detecte le motif
      // "beaucoup de reponses fausses ET tres rapides" plutot qu'une simple
      // suite, pour tolerer une erreur isolee sans declencher a tort.
      const estRapide = secondesEcoulees < 1.7;
      recentRounds.current = [...recentRounds.current, { wrong: true, fast: estRapide }].slice(-4);
      const fenetre = recentRounds.current;
      const declenche = fenetre.length === 4 && fenetre.filter((r) => r.wrong && r.fast).length >= 3;

      if (declenche) {
        setTimeout(() => {
          setFeedback(null);
          setAnswered(null);
          setShowSafetyCheck(true);
          speakSmart('On dirait que tu réponds vite sans trop regarder. Est-ce que c\'est trop difficile ?');
        }, 700);
      } else if (errorsThisRound.current >= 3) {
        // La bonne reponse vient d'etre revelee en surbrillance : on laisse
        // un peu plus de temps pour que l'enfant la voie avant de continuer.
        setTimeout(() => {
          setFeedback(null);
          setAnswered(null);
        }, 2200);
      } else {
        setTimeout(() => {
          setFeedback(null);
          setAnswered(null);
        }, 700);
      }
    }
  }

  async function proceedAfterMapChallenge() {
    setMapChallenge(null);
    if (round >= TOTAL_ROUNDS) {
      await finishSession();
    } else {
      setRound((r) => r + 1);
      const { niveau, palier } = gradeAndPalierFromRung(rungWithSessionRamp(rung, round + 1, TOTAL_ROUNDS, maxRung));
      loadRound(miniJeuId, niveau, palier);
    }
  }

  async function handleSafetyResponse(tropDur) {
    setShowSafetyCheck(false);
    if (miniJeuId) {
      await supabase.from('signalements_difficulte').insert({
        profil_id: profil.id,
        mini_jeu_id: miniJeuId,
        trop_dur: tropDur,
      });
    }
    if (tropDur) {
      speakSmart("Pas de souci ! On va s'entraîner sur des choses un peu plus simples la prochaine fois.");
      setTimeout(() => finishSession(), 2600);
    } else {
      recentRounds.current = [];
      if (attentionChosenOnce.current) {
        // Deja arrive une fois dans cette session malgre la promesse de faire
        // attention : on force une petite pause avant de pouvoir retoucher.
        setForcedPause(true);
        setTimeout(() => setForcedPause(false), 4000);
      }
      attentionChosenOnce.current = true;
    }
  }

  if (sessionDone) {
    return <SessionEndScreen profil={profil} summary={sessionSummary} navigation={navigation} onContinue={!limiteAtteinteIci ? proceedToNextLevel : undefined} />;
  }

  if (transitioning) {
    return (
      <View style={styles.center}>
        <BouncingWrap><Noisette size={80} /></BouncingWrap>
        <Text style={{ fontSize: 22, fontWeight: '800', color: colors.mossDeep, textAlign: 'center', marginTop: 16 }}>
          {transitioning}
        </Text>
        <Text style={{ fontSize: 30, marginTop: 8 }}>🎉</Text>
        <Pressable style={[styles.button, { marginTop: 24, paddingHorizontal: 32 }]} onPress={proceedToNextLevel}>
          <Text style={styles.buttonText}>▶️ Continuer</Text>
        </Pressable>
      </View>
    );
  }

  if (noContent) {
    return (
      <View style={styles.center}>
        <BouncingWrap><Noisette size={72} /></BouncingWrap>
        <Text style={{ fontSize: 18, fontWeight: '700', color: colors.mossDeep, textAlign: 'center', marginTop: 16, paddingHorizontal: 24 }}>
          Pas encore assez de questions pour ce thème à ce niveau !
        </Text>
        <Pressable style={[styles.button, { marginTop: 20 }]} onPress={() => navigation.goBack()}>
          <Text style={styles.buttonText}>‹ Retour</Text>
        </Pressable>
      </View>
    );
  }

  if (loading || !promptData) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.mossDeep} />
      </View>
    );
  }

  if (showSafetyCheck) {
    return (
      <View style={styles.safetyCheckScreen}>
        <BouncingWrap><Noisette size={72} /></BouncingWrap>
        <Text style={styles.safetyCheckTitle}>On dirait que tu réponds vite…</Text>
        <Text style={styles.safetyCheckQuestion}>Est-ce que c'est trop difficile ?</Text>
        <Pressable
          style={styles.listenButton}
          onPress={() => speakSmart("Est-ce que c'est trop difficile ?")}
        >
          <Text style={styles.listenText}>🎤 Réécouter</Text>
        </Pressable>
        <View style={styles.safetyCheckButtons}>
          <Pressable style={styles.safetyCheckBtnHard} onPress={() => handleSafetyResponse(true)}>
            <Text style={styles.safetyCheckEmoji}>😖</Text>
            <Text style={styles.safetyCheckBtnText}>Oui, c'est trop dur</Text>
          </Pressable>
          <Pressable style={styles.safetyCheckBtnOk} onPress={() => handleSafetyResponse(false)}>
            <Text style={styles.safetyCheckEmoji}>😊</Text>
            <Text style={styles.safetyCheckBtnText}>Non, je vais faire attention</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  // Toutes les cases de reponse doivent avoir la meme taille de police par
  // defaut ; seule une reponse qui depasse nettement les autres (2 caracteres
  // ou plus de plus que la plus courte) est reduite, pour ne jamais avoir
  // une case avec un texte visiblement plus petit que ses voisines sans
  // raison.
  const longueursOptions = optionsOrder.map((o) => String(o).length);
  const longueurMin = longueursOptions.length ? Math.min(...longueursOptions) : 0;

  return (
    <ScrollView contentContainerStyle={[styles.gameScreenScroll, { backgroundColor: themeBgForGame(jeuCode) }]}>
      <View style={styles.topBar}>
        <Pressable onPress={() => navigation.goBack()}>
          <Text style={styles.back}>‹</Text>
        </Pressable>
        <Text style={styles.gameTitle}>{jeuTitre}</Text>
        {onRequestRecalibrate && (
          <Pressable onPress={onRequestRecalibrate} hitSlop={10} style={{ marginRight: 6 }}>
            <Text style={{ fontSize: 20 }}>🔄</Text>
          </Pressable>
        )}
        <Text style={styles.roundLabel}>{round}/{TOTAL_ROUNDS}</Text>
      </View>

      <NiveauBadge rung={rung} />
      {toastNiveau != null && <NiveauSuperieurToast rung={toastNiveau} />}

      {perfectStreak > 0 && (
        <View style={styles.streakRow}>
          {Array.from({ length: Math.min(perfectStreak, 5) }).map((_, i) => (
            <Text key={i} style={styles.streakStar}>⭐</Text>
          ))}
        </View>
      )}

      {forcedPause && (
        <View style={styles.forcedPauseBanner}>
          <Text style={styles.forcedPauseText}>🌿 Prends un instant pour bien regarder…</Text>
        </View>
      )}

      {Character ? (
        <View style={styles.gameCharacter}>
          <BouncingWrap><Character size={48} /></BouncingWrap>
          <ConfettiBurst trigger={showConfetti} />
        </View>
      ) : null}

      <View style={styles.promptZone}>
        <PromptExtras promptData={promptData} customVisual={customVisual} />
        <Text style={styles.promptText}>{promptData.promptText}</Text>
        {promptData.speak ? (
          <Pressable
            style={styles.listenButton}
            onPress={() => promptData.soundEffect ? playSoundEffect(promptData.soundEffect) : speak(promptData.speak)}
          >
            <Text style={styles.listenText}>🎤 Écouter</Text>
          </Pressable>
        ) : null}
      </View>

      {feedback && (
        <PopIn key={feedback + round}>
          <Text style={[styles.feedback, feedback === 'Bravo !' ? styles.feedbackSuccess : styles.feedbackError]}>
            {feedback}
          </Text>
        </PopIn>
      )}

      {customVisual ? (
        (() => { const CustomVisual = customVisual; return <CustomVisual promptData={promptData} onOptionPress={onOptionPress} answered={answered} />; })()
      ) : (
      <View style={styles.answerZone}>
        <Text style={styles.answerZoneLabel}>Ta réponse</Text>
        <View style={styles.stonesWrap}>
          {optionsOrder.map((option, i) => {
            const isAnswered = answered !== null;
            const isThisCorrect = reponsesEquivalentes(option, promptData.correct);
            const isThisAnswer = isAnswered && reponsesEquivalentes(option, answered);
            // On ne revele la bonne reponse en surbrillance que si l'enfant
            // l'a trouvee, ou apres 3 erreurs sur CETTE question - jamais
            // immediatement a la premiere erreur, pour ne pas donner la
            // reponse en meme temps que l'echec.
            const revealCorrect = (isAnswered && isThisAnswer) || errorsThisRound.current >= 3;
            const bg = STONE_COLORS[i % STONE_COLORS.length];
            // Un emoji seul (comme ❤️ ou 🫁) doit etre affiche bien plus
            // grand qu'un mot ou une phrase, sinon il paraît minuscule dans
            // un aussi grand bouton.
            const estUnEmojiSeul = String(option).length <= 4;
            // Ne reduit CETTE case que si elle depasse nettement les autres
            // (2 caracteres ou plus) - sinon toutes les cases gardent la
            // meme taille de police par defaut, pour un rendu uniforme.
            const depasseLesAutres = String(option).length - longueurMin >= 2;
            return (
              <Pressable
                key={i}
                disabled={isAnswered}
                onPress={() => onOptionPress(option)}
                hitSlop={14}
                style={[
                  styles.optionButton,
                  { backgroundColor: bg },
                  isAnswered && isThisCorrect && revealCorrect && styles.optionCorrect,
                  isAnswered && isThisAnswer && !isThisCorrect && styles.optionWrong,
                ]}
              >
                <Text
                  style={uniformOptions ? [styles.optionText, { fontSize: uniformOptionFontSize(option) }] : [
                    styles.optionText,
                    estUnEmojiSeul && styles.optionTextIcon,
                    depasseLesAutres && { fontSize: 17 },
                  ]}
                  numberOfLines={singleLineOptions ? 1 : 2}
                  adjustsFontSizeToFit
                  minimumFontScale={uniformOptions ? 0.75 : singleLineOptions ? 0.5 : 0.7}
                >
                  {String(option)}
                </Text>
                <Pressable
                  style={[styles.optionListenBtn, estUnEmojiSeul && styles.optionListenBtnBas]}
                  onPress={() => speakPhonemeOuTexte(String(option))}
                  hitSlop={10}
                >
                  <Text style={{ fontSize: 15 }}>🎤</Text>
                </Pressable>
              </Pressable>
            );
          })}
        </View>
      </View>
      )}
    </ScrollView>
  );
}

// ============================================================
// Les Sons Magiques
// ============================================================
function buildSonsPrompt(d) {
  switch (d.etape) {
    case 'segmenter':
      return {
        icon: d.icon,
        promptText: 'Combien de syllabes dans ce mot ?',
        speak: d.mot,
        mandatorySpeak: false, // une image est deja visible
        options: d.options,
        correct: d.syllabes,
      };
    case 'rimer':
      return {
        icon: d.cible_icon,
        promptText: 'Quel mot rime avec celui-ci ?',
        speak: d.cible,
        mandatorySpeak: false, // une image est deja visible
        options: d.options,
        correct: d.bonne_reponse,
      };
    case 'fusionner': {
      const correct = d.options.find((o) => o.toLowerCase() === String(d.son).toLowerCase()) ?? d.options[0];
      // Retire les leurres qui sonnent EXACTEMENT pareil que la bonne
      // reponse (ex: proposer "O" et "EAU" en meme temps n'a pas de sens,
      // c'est le meme son) - retour de Thierry. Complete avec des lettres
      // de secours si besoin (voir filtrerLeurresEquivalents).
      return {
        promptText: 'Quelle lettre fait ce son ?',
        speak: d.son, // brut : speakPhonemeOuTexte reconnait lui-meme les sons enregistres
        mandatorySpeak: true, // aucune image : le son doit etre entendu
        options: filtrerLeurresEquivalents(d.options, correct),
        correct,
      };
    }
    case 'fusionner_syllabe': {
      return {
        promptText: 'Quelle syllabe fait "' + d.son1 + '" + "' + d.son2 + '" ?',
        speak: [d.son1, d.son2], // deux sons bruts, joues l'un apres l'autre
        mandatorySpeak: true, // aucune image : le son doit etre entendu
        options: filtrerLeurresEquivalents(d.options, d.resultat),
        correct: d.resultat,
      };
    }
    case 'manipuler': {
      const instruction = d.instruction === 'enlever'
        ? 'Dis "' + d.mot_depart + '" sans le son "' + d.son_cible + '"'
        : 'Dans "' + d.mot_depart + '", remplace "' + d.son_cible + '" par "' + d.son_ajoute + '"';
      return {
        promptText: instruction,
        speak: d.mot_depart,
        mandatorySpeak: true, // aucune image : le mot doit etre entendu
        options: d.options,
        correct: d.resultat,
      };
    }
    case 'premiere_syllabe':
      return {
        icon: d.icon,
        promptText: 'Quelle est la première syllabe de ce mot ?',
        speak: d.mot,
        mandatorySpeak: false, // une image est deja visible
        options: d.syllabes,
        correct: d.reponse,
      };
    case 'comprehension':
      return {
        texteAffiche: d.texte,
        promptText: d.question,
        speak: `${d.texte} ${d.question}`,
        mandatorySpeak: true, // c'est un texte a lire/entendre, coeur de l'exercice
        options: d.options,
        correct: d.bonne_reponse,
      };
    default:
      return { promptText: '...', options: [], correct: null };
  }
}

function SonsMagiquesScreen({ route, navigation }) {
  return (
    <CalibratedChoiceGame
      route={route}
      navigation={navigation}
      jeuCode="sons_magiques"
      Character={Maestro}
      jeuTitre="🎵 Les Sons Magiques"
      buildPrompt={buildSonsPrompt}
    />
  );
}

// ============================================================
// Les Pommes de Luma
// ============================================================
function buildLumaPrompt(d) {
  // Un objet different tire au hasard a chaque manche (pas toujours des
  // pommes), pour varier ce qu'on demande de compter/comparer.
  const objet = pickRandomObjet((d.cible ?? 0) + (d.decomposition ? d.decomposition[0] * 7 : 0) + Date.now() % 97);
  const nomObjetPluriel = { '🍎': 'pommes', '🍓': 'fraises', '🍌': 'bananes', '🍇': 'grappes de raisin', '🍊': 'oranges', '⭐': 'étoiles', '🎈': 'ballons', '🐝': 'abeilles', '🐞': 'coccinelles', '🦋': 'papillons', '🐣': 'poussins', '🌸': 'fleurs', '🍄': 'champignons', '🐚': 'coquillages', '🎲': 'dés', '🧩': 'pièces de puzzle', '🚗': 'voitures', '🎁': 'cadeaux', '🦆': 'canards', '🐟': 'poissons' }[objet] ?? 'objets';
  switch (d.etape) {
    case 'concret': {
      // Objets-pieges optionnels (definis dans le contenu) : varie la
      // mecanique de comptage repetee sur plusieurs manches sans changer la
      // question - d'abord uniquement l'objet a compter, puis un objet
      // piege s'ajoute au milieu (a ne pas compter), puis leurs positions
      // sont simplement remelangees d'une manche a l'autre.
      let distracteurIcon = null;
      if (d.distracteur?.count > 0) {
        const pool = OBJETS_A_COMPTER.filter((o) => o !== objet);
        distracteurIcon = pool[Math.floor(Math.random() * pool.length)] ?? '🍐';
      }
      return {
        emojiCount: d.cible,
        emojiIcon: objet,
        emojiDistracteurCount: d.distracteur?.count ?? 0,
        emojiDistracteurIcon: distracteurIcon,
        promptText: `Combien de ${nomObjetPluriel} vois-tu ?`,
        speak: `Combien de ${nomObjetPluriel} vois-tu ?`,
        mandatorySpeak: false, // les objets sont visibles a l'ecran
        options: d.options,
        correct: d.cible,
      };
    }
    case 'chiffre':
      return {
        emojiCount: d.cible,
        emojiIcon: objet,
        promptText: 'Quel chiffre correspond à cette quantité ?',
        speak: 'Quel chiffre correspond à cette quantité ?',
        mandatorySpeak: false,
        options: d.options,
        correct: d.cible,
      };
    case 'image': {
      const a = d.decomposition[0];
      const b = d.decomposition[1];
      return {
        emojiSplit: [a, b],
        emojiIcon: objet,
        promptText: a + ' + ' + b + ' = ?',
        speak: `${a} plus ${b}, ça fait combien ?`,
        mandatorySpeak: false, // le calcul est deja affiche en chiffres
        options: [d.cible, d.cible - 1, d.cible + 1],
        correct: d.cible,
      };
    }
    case 'abstrait': {
      const symboles = { addition: '+', soustraction: '−', multiplication: '×', division: '÷' };
      const symbole = symboles[d.operation] ?? '+';
      return {
        promptText: d.a + ' ' + symbole + ' ' + d.b + ' = ?',
        speak: `${d.a} ${d.operation === 'addition' ? 'plus' : d.operation === 'soustraction' ? 'moins' : d.operation === 'multiplication' ? 'fois' : 'divisé par'} ${d.b}, ça fait combien ?`,
        mandatorySpeak: false, // le calcul est deja affiche en chiffres
        options: d.options,
        correct: d.resultat,
      };
    }
    case 'comparer': {
      // Varie aleatoirement le sens de la question (gauche vs droite, ou
      // droite vs gauche) plutot que de toujours demander la meme chose -
      // la reponse est recalculee selon le sens choisi.
      const demandeDepuisGauche = Math.random() < 0.5;
      const a = demandeDepuisGauche ? d.gauche : d.droite;
      const b = demandeDepuisGauche ? d.droite : d.gauche;
      const reponseCalculee = a > b ? 'plus' : a < b ? 'moins' : 'autant';
      const cote1 = demandeDepuisGauche ? 'gauche' : 'droite';
      const cote2 = demandeDepuisGauche ? 'droite' : 'gauche';
      const question = `Le groupe de ${cote1} a-t-il plus, moins ou autant que celui de ${cote2} ?`;
      return {
        emojiCompare: [d.gauche, d.droite],
        emojiIcon: objet,
        promptText: question,
        speak: question,
        mandatorySpeak: false, // les groupes sont visibles
        options: ['plus', 'moins', 'autant'],
        correct: reponseCalculee,
      };
    }
    default:
      return { promptText: '...', options: [], correct: null };
  }
}

// ============================================================
// Le Monde en Capitales — geographie (drapeaux, pays, capitales)
// ============================================================
// Utilise uniquement pour l'etape 'drapeau_capitale' : le contenu en base
// ne stocke que l'emoji du drapeau pour cette etape-la (pas le nom du
// pays), donc on le retrouve ici pour pouvoir le dire et l'ecrire a cote
// du drapeau - ca aide a associer le drapeau au pays, comme demande,
// plutot que de demander une capitale "de ce pays" sans jamais le nommer.
const DRAPEAU_VERS_PAYS = {
  '🇦🇴': 'l\'Angola', '🇦🇷': 'l\'Argentine', '🇦🇺': 'l\'Australie', '🇧🇩': 'le Bangladesh',
  '🇧🇪': 'la Belgique', '🇧🇬': 'la Bulgarie', '🇧🇮': 'le Burundi', '🇧🇴': 'la Bolivie',
  '🇧🇼': 'le Botswana', '🇨🇩': 'la République démocratique du Congo', '🇨🇬': 'le Congo',
  '🇨🇭': 'la Suisse', '🇨🇮': 'la Côte d\'Ivoire', '🇨🇱': 'le Chili', '🇨🇲': 'le Cameroun',
  '🇨🇴': 'la Colombie', '🇨🇺': 'Cuba', '🇨🇿': 'la République tchèque', '🇩🇿': 'l\'Algérie',
  '🇪🇨': 'l\'Équateur', '🇪🇪': 'l\'Estonie', '🇪🇹': 'l\'Éthiopie', '🇫🇮': 'la Finlande',
  '🇬🇦': 'le Gabon', '🇬🇳': 'la Guinée', '🇬🇷': 'la Grèce', '🇭🇷': 'la Croatie',
  '🇭🇺': 'la Hongrie', '🇮🇩': 'l\'Indonésie', '🇮🇱': 'Israël', '🇮🇳': 'l\'Inde',
  '🇮🇶': 'l\'Irak', '🇮🇷': 'l\'Iran', '🇮🇸': 'l\'Islande', '🇯🇲': 'la Jamaïque',
  '🇰🇪': 'le Kenya', '🇰🇷': 'la Corée du Sud', '🇱🇧': 'le Liban', '🇱🇰': 'le Sri Lanka',
  '🇱🇹': 'la Lituanie', '🇱🇻': 'la Lettonie', '🇲🇦': 'le Maroc', '🇲🇳': 'la Mongolie',
  '🇲🇼': 'le Malawi', '🇲🇾': 'la Malaisie', '🇲🇿': 'le Mozambique', '🇳🇦': 'la Namibie',
  '🇳🇬': 'le Nigeria', '🇳🇱': 'les Pays-Bas', '🇳🇴': 'la Norvège', '🇳🇵': 'le Népal',
  '🇳🇿': 'la Nouvelle-Zélande', '🇵🇪': 'le Pérou', '🇵🇰': 'le Pakistan', '🇵🇱': 'la Pologne',
  '🇵🇹': 'le Portugal', '🇵🇾': 'le Paraguay', '🇷🇴': 'la Roumanie', '🇷🇸': 'la Serbie',
  '🇷🇺': 'la Russie', '🇷🇼': 'le Rwanda', '🇸🇦': 'l\'Arabie saoudite', '🇸🇪': 'la Suède',
  '🇸🇬': 'Singapour', '🇸🇰': 'la Slovaquie', '🇸🇾': 'la Syrie', '🇹🇭': 'la Thaïlande',
  '🇹🇳': 'la Tunisie', '🇹🇷': 'la Turquie', '🇹🇼': 'Taïwan', '🇺🇦': 'l\'Ukraine',
  '🇺🇾': 'l\'Uruguay', '🇻🇪': 'le Venezuela', '🇻🇳': 'le Vietnam', '🇾🇪': 'le Yémen',
  '🇿🇲': 'la Zambie',
};

function buildGeoPrompt(d) {
  switch (d.etape) {
    case 'drapeau_pays':
      return {
        icon: d.drapeau,
        promptText: 'Quel est ce pays ?',
        speak: 'Quel est ce pays ?',
        mandatorySpeak: false,
        options: d.options,
        correct: d.reponse,
      };
    case 'pays_capitale':
      return {
        promptText: `Quelle est la capitale ${d.pays_de ?? 'de ' + d.pays} ?`,
        speak: `Quelle est la capitale ${d.pays_de ?? 'de ' + d.pays} ?`,
        mandatorySpeak: false, // le nom du pays est deja ecrit a l'ecran
        options: d.options,
        correct: d.reponse,
      };
    case 'drapeau_capitale': {
      const pays = DRAPEAU_VERS_PAYS[d.drapeau];
      const question = pays ? `Quelle est la capitale de ${pays} ?` : 'Quelle est la capitale de ce pays ?';
      return {
        icon: d.drapeau,
        promptText: question,
        speak: question,
        mandatorySpeak: false, // le pays est deja ecrit a l'ecran quand on le connait
        options: d.options,
        correct: d.reponse,
      };
    }
    case 'animal_pays':
      return {
        icon: d.animal,
        promptText: 'Quel pays a cet animal comme emblème ?',
        speak: 'Quel pays a cet animal comme emblème ?',
        mandatorySpeak: false,
        options: d.options,
        correct: d.reponse,
      };
    case 'langue_pays':
      return {
        promptText: `Quelle langue parle-t-on principalement ${d.pays_en ?? 'en ' + d.pays} ?`,
        speak: `Quelle langue parle-t-on principalement ${d.pays_en ?? 'en ' + d.pays} ?`,
        mandatorySpeak: false,
        options: d.options,
        correct: d.reponse,
      };
    case 'monument_pays':
      return {
        icon: d.monument,
        promptText: 'Dans quel pays se trouve ce monument ?',
        speak: 'Dans quel pays se trouve ce monument ?',
        mandatorySpeak: false,
        options: d.options,
        correct: d.reponse,
      };
    default:
      return { promptText: '...', options: [], correct: null };
  }
}

const MONDE_THEMES = [
  { key: 'alea', label: '🌍 Mélange de tout', labelSpeak: 'Mélange de tout', filter: null, titre: '🌍 Le Monde en Capitales' },
  { key: 'drapeau', label: '🏳️ Les drapeaux', labelSpeak: 'Les drapeaux', filter: { field: 'categorie', value: 'drapeau' }, titre: '🏳️ Les Drapeaux du Monde' },
  { key: 'capitale', label: '🏛️ Les capitales', labelSpeak: 'Les capitales', filter: { field: 'categorie', value: 'capitale' }, titre: '🏛️ Les Capitales' },
  { key: 'langue', label: '🗣️ Les langues', labelSpeak: 'Les langues', filter: { field: 'categorie', value: 'langue' }, titre: '🗣️ Les Langues du Monde' },
];
const MONDE_CONTINENTS = [
  { key: 'Europe', label: '🇪🇺 Europe', labelSpeak: 'Europe' },
  { key: 'Afrique', label: '🌍 Afrique', labelSpeak: 'Afrique' },
  { key: 'Asie', label: '🌏 Asie', labelSpeak: 'Asie' },
  { key: 'Amerique', label: '🌎 Amérique', labelSpeak: 'Amérique' },
  { key: 'Oceanie', label: '🏝️ Océanie', labelSpeak: 'Océanie' },
];

function MondeCapitalesScreen({ route, navigation }) {
  const [choix, setChoix] = useState(null); // theme choisi, ou null = ecran de choix
  const [showContinents, setShowContinents] = useState(false);

  if (choix) {
    return (
      <CalibratedChoiceGame
        route={route}
        navigation={navigation}
        jeuCode="monde_capitales"
        Character={Noisette}
        jeuTitre={choix.titre}
        buildPrompt={buildGeoPrompt}
        maxRung={MAX_CONTENT_RUNG}
        themeFilter={choix.filter}
        uniformOptions
      />
    );
  }

  return (
    <ScrollView contentContainerStyle={[styles.container, { paddingTop: 24, paddingBottom: 24 }]}>
      <Pressable onPress={() => navigation.goBack()}>
        <Text style={styles.back}>‹</Text>
      </Pressable>
      <Text style={{ fontSize: 20, fontWeight: '800', color: colors.mossDeep, textAlign: 'center', marginVertical: 10 }}>
        🌍 Choisis un thème !
      </Text>
      <Pressable
        style={styles.helperText}
        onPress={() => speakSmart('Choisis un thème pour jouer : mélange de tout, drapeaux, capitales, animaux, langues, monuments, îles, ou par continent.')}
      >
        <Text style={{ textAlign: 'center', fontSize: 12, color: colors.ink, opacity: 0.6, marginBottom: 4 }}>🎤 Touche pour entendre les choix</Text>
      </Pressable>
      {!showContinents ? (
        <>
          {MONDE_THEMES.map((t) => (
            <Pressable
              key={t.key}
              style={[styles.button, { marginTop: 8, paddingVertical: 10 }]}
              onPress={() => { speakSmart(t.labelSpeak); setChoix(t); }}
            >
              <Text style={[styles.buttonText, { fontSize: 15 }]}>{t.label}</Text>
            </Pressable>
          ))}
          <Pressable
            style={[styles.button, { marginTop: 8, paddingVertical: 10, backgroundColor: colors.sand }]}
            onPress={() => setShowContinents(true)}
          >
            <Text style={[styles.buttonText, { fontSize: 15, color: colors.ink }]}>🗺️ Par continent</Text>
          </Pressable>
        </>
      ) : (
        <>
          {MONDE_CONTINENTS.map((c) => (
            <Pressable
              key={c.key}
              style={[styles.button, { marginTop: 10 }]}
              onPress={() => {
                speakSmart(c.labelSpeak);
                setChoix({ filter: { field: 'continent', value: c.key }, titre: `${c.label} - Le Monde en Capitales` });
              }}
            >
              <Text style={styles.buttonText}>{c.label}</Text>
            </Pressable>
          ))}
          <Pressable style={{ marginTop: 14, alignItems: 'center' }} onPress={() => setShowContinents(false)}>
            <Text style={{ color: colors.ink, opacity: 0.6, fontWeight: '600' }}>‹ Retour aux thèmes</Text>
          </Pressable>
        </>
      )}
    </ScrollView>
  );
}

// ============================================================
// Le Jeu des Intrus — logique (reperer l'element qui ne va pas)
// ============================================================
function buildIntrusPrompt(d) {
  // Varie la formulation de la consigne d'une manche a l'autre (meme
  // question au fond : trouver l'intrus) pour eviter d'entendre
  // exactement la meme phrase a chaque fois.
  const formulations = [
    { promptText: "Trouve l'intrus !", speak: "Trouve l'intrus, celui qui ne va pas avec les autres." },
    { promptText: "Lequel ne va pas avec les autres ?", speak: "Lequel de ces mots ne va pas avec les autres ?" },
    { promptText: "Quel est l'intrus ?", speak: "Regarde bien : quel est l'intrus dans cette liste ?" },
    { promptText: "Trouve celui qui est différent !", speak: "Trouve celui qui est différent des trois autres." },
  ];
  const choix = formulations[Math.floor(Math.random() * formulations.length)];
  return {
    promptText: choix.promptText,
    speak: choix.speak,
    mandatorySpeak: false,
    options: d.items,
    correct: d.intrus,
  };
}

function JeuIntrusScreen({ route, navigation }) {
  return (
    <CalibratedChoiceGame
      route={route}
      navigation={navigation}
      jeuCode="jeu_intrus"
      Character={Noisette}
      jeuTitre="🔍 Le Jeu des Intrus"
      buildPrompt={buildIntrusPrompt}
      maxRung={MAX_CONTENT_RUNG}
    />
  );
}

// ============================================================
// Les Empreintes de la Clairière — logique (suites a completer)
// ============================================================
function buildSuitePrompt(d) {
  return {
    visual: d.sequence.join('   ') + '   ❓',
    promptText: 'Que vient ensuite ?',
    speak: 'Que vient ensuite dans cette suite ?',
    mandatorySpeak: false,
    options: d.options,
    correct: d.suivant,
  };
}

function EmpreintesClairiereScreen({ route, navigation }) {
  return (
    <CalibratedChoiceGame
      route={route}
      navigation={navigation}
      jeuCode="empreintes_clairiere"
      Character={Luma}
      jeuTitre="🐾 Les Empreintes de la Clairière"
      buildPrompt={buildSuitePrompt}
      maxRung={MAX_CONTENT_RUNG}
    />
  );
}

// ============================================================
// La Balance de la Prairie — maths (equilibrer une balance)
// Vraie balance visuelle a deux plateaux qui s'inclinent pour trouver
// l'equilibre (garde, c'est ce qui rend la balance parlante). Ce qui
// change : au lieu d'ajouter un seul type de poids en boucle (trop facile,
// il suffisait de regarder la barre redevenir horizontale sans vraiment
// calculer), l'enfant choisit desormais parmi une dizaine de poids de
// VALEURS DIFFERENTES (1 a 10) a combiner - il doit vraiment calculer
// quelle combinaison atteint le bon total, pas juste taper au hasard en
// regardant la balance.
// ============================================================
function buildEquilibrePrompt(d) {
  // Si un poids est deja pose de l'autre cote (d.droit_connu), on le dit
  // explicitement - retour de Thierry : sinon rien n'indique a l'enfant
  // pourquoi ses poids ajoutes ne doivent pas forcement faire le total
  // affiche a gauche (le poids deja la n'etait meme pas visible avant).
  const texte = d.droit_connu > 0
    ? `Il y a déjà ${formatPoidsValeur(d.droit_connu)} posé de l'autre côté. Ajoute des poids pour équilibrer la balance !`
    : 'Choisis des poids pour équilibrer la balance !';
  return {
    promptText: texte,
    speak: texte,
    mandatorySpeak: true,
    gauche: d.gauche,
    droitConnu: d.droit_connu,
    correct: d.manque,
    precision: d.precision ?? 0, // 0 = entiers, 1 ou 2 decimales selon le niveau
    options: d.options, // non affiche (customVisual gere sa propre interface), garde pour ne pas casser le moteur partage qui melange "options" a chaque manche
  };
}

// Genere des denominations de poids "façon pieces de monnaie" (1, 2, 5, 10,
// 20, 50...) adaptees a l'ampleur du nombre a atteindre - avec ce systeme,
// jamais plus de 2 poids identiques ne sont necessaires pour atteindre
// n'importe quel nombre (largement sous la limite de 5 demandee). S'adapte
// aussi aux decimales (CM1 = 1 decimale, CM2 = 2 decimales) en descendant
// l'echelle des denominations en dessous de l'unite.
function genererDenominationsPoids(target, precision) {
  const facteur = Math.pow(10, precision);
  const targetEntier = Math.max(1, Math.round(target * facteur));
  const denomsEntiers = [];
  let echelle = 1;
  while (echelle <= targetEntier) {
    denomsEntiers.push(echelle, echelle * 2, echelle * 5);
    echelle *= 10;
  }
  return denomsEntiers
    .filter((d) => d <= targetEntier)
    .sort((a, b) => a - b)
    .map((d) => Math.round((d / facteur) * 100) / 100);
}

// Plusieurs palettes de couleurs pour les poids, tirees au hasard une fois
// par session (pas a chaque manche) pour casser la routine si l'enfant
// reste longtemps sur ce jeu - meme principe deja teste sur d'autres jeux.
const BALANCE_PALETTES = [
  ['#7BB6E8', '#F2A65A', '#8FD19E', '#E8899A', '#C9A6E8', '#F5C542', '#6FBF9E', '#E8896B', '#9AA6E8', '#D68FC9'],
  ['#F28C8C', '#8CC7F2', '#F2D68C', '#8CF2B0', '#C78CF2', '#F2A88C', '#8CF2E0', '#F28CD6', '#B0F28C', '#8C9AF2'],
  ['#5C8A99', '#B08968', '#7A9E7E', '#C68B59', '#8E7CC3', '#D4A574', '#6B9F8F', '#B5838D', '#A3B18A', '#6D6875'],
];

function formatPoidsValeur(v) {
  if (Number.isInteger(v)) return String(v);
  return String(v).replace('.', ',');
}

// Taille du bouton (echelle logarithmique, pour que les tres grandes et
// tres petites denominations restent toutes lisibles sans que les
// extremes deviennent absurdes).
function tailleBoutonPoids(valeur, toutesDenominations) {
  const minV = Math.min(...toutesDenominations);
  const maxV = Math.max(...toutesDenominations);
  if (maxV === minV) return 44;
  const ratio = (Math.log(valeur) - Math.log(minV)) / (Math.log(maxV) - Math.log(minV));
  return Math.round(32 + ratio * 26); // 32 a 58
}

function PoidsBouton({ valeur, taille, onPress, disabled, palette }) {
  const couleur = palette[Math.abs(Math.round(valeur * 100)) % palette.length];
  return (
    <Pressable disabled={disabled} onPress={onPress} style={{
      width: taille, height: taille, borderRadius: taille / 2, backgroundColor: couleur,
      alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'rgba(0,0,0,0.15)', margin: 3,
    }}>
      <Text style={{ fontWeight: '800', color: '#fff', fontSize: Math.max(11, taille * 0.36) }}>{formatPoidsValeur(valeur)}</Text>
    </Pressable>
  );
}

// Un poids pose dans l'assiette : rendu comme une "tranche" empilee, dont
// la HAUTEUR est proportionnelle a sa valeur (echelle logarithmique) - donc
// la pile grandit visiblement en volume, pas seulement en nombre de
// pastilles, comme demande.
function TrancheEmpilee({ valeur, toutesDenominations, onPress, disabled, palette }) {
  const minV = Math.min(...toutesDenominations);
  const maxV = Math.max(...toutesDenominations);
  const ratio = maxV === minV ? 0.5 : (Math.log(valeur) - Math.log(minV)) / (Math.log(maxV) - Math.log(minV));
  const hauteur = Math.round(10 + ratio * 20); // 10 a 30
  const couleur = palette[Math.abs(Math.round(valeur * 100)) % palette.length];
  return (
    <Pressable disabled={disabled} onPress={onPress} style={{
      width: '86%', height: hauteur, borderRadius: 6, backgroundColor: couleur,
      alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(0,0,0,0.15)', marginTop: 2,
    }}>
      <Text style={{ fontWeight: '800', color: '#fff', fontSize: Math.min(13, hauteur * 0.55) }}>{formatPoidsValeur(valeur)}</Text>
    </Pressable>
  );
}

function BalanceVisual({ promptData, onOptionPress, answered }) {
  const [poses, setPoses] = useState([]); // liste des valeurs de poids poses sur le plateau droit
  const inclinaisonAnim = useRef(new Animated.Value(0)).current;
  // Palette tiree au hasard une fois par session (stable tant que l'ecran
  // reste monte), pas a chaque manche - casse la routine sans changer
  // l'apparence en pleine reflexion.
  const palette = useMemo(() => BALANCE_PALETTES[Math.floor(Math.random() * BALANCE_PALETTES.length)], []);

  const precision = promptData.precision ?? 0;
  const denominations = useMemo(
    () => genererDenominationsPoids(Math.max(promptData.gauche, promptData.correct + promptData.droitConnu, 1), precision),
    [promptData]
  );

  // Remet a zero a chaque nouvelle manche (nouvelle question).
  useEffect(() => { setPoses([]); }, [promptData]);

  const totalAjoute = poses.reduce((s, v) => s + v, 0);
  const totalDroite = Math.round((promptData.droitConnu + totalAjoute) * 100) / 100;
  const difference = totalDroite - promptData.gauche;
  const cibleInclinaison = Math.max(-16, Math.min(16, difference * 2.2));

  // Animation "recherche de stabilite" : le fleau oscille legerement avant
  // de se stabiliser a chaque poids ajoute ou retire, comme une vraie
  // balance physique, plutot qu'un saut instantane.
  useEffect(() => {
    Animated.spring(inclinaisonAnim, {
      toValue: cibleInclinaison,
      friction: 4,
      tension: 40,
      useNativeDriver: true,
    }).start();
  }, [cibleInclinaison]);

  const rotationInterpolee = inclinaisonAnim.interpolate({
    inputRange: [-16, 16],
    outputRange: ['-16deg', '16deg'],
  });

  function ajouterPoids(valeur) {
    if (answered !== null) return;
    setPoses((p) => [...p, valeur]);
    speakSmart(formatPoidsValeur(valeur));
  }
  function retirerPoids(index) {
    if (answered !== null) return;
    setPoses((p) => p.filter((_, i) => i !== index));
  }
  function toutRetirer() {
    if (answered !== null) return;
    setPoses([]);
  }

  return (
    <View style={{ alignItems: 'center', flex: 1, paddingHorizontal: 12, paddingTop: 4 }}>
      {/* Le fleau ET les deux assiettes pivotent ensemble comme un seul
          bloc rigide autour du point central - c'est ce qui donne le vrai
          effet de balance physique (pas des mouvements independants). */}
      <Animated.View style={{
        flexDirection: 'row', alignItems: 'center', width: '100%',
        transform: [{ rotate: rotationInterpolee }],
      }}>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <View style={[styles.balanceAssiette, { borderColor: '#B8B0A6', justifyContent: 'center' }]}>
            <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: '#B8B0A6', alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 11 }}>⚖️</Text>
            </View>
            <Text style={styles.balancePlateauLabel}>{formatPoidsValeur(promptData.gauche)}</Text>
          </View>
          <View style={{ width: 2, height: 16, backgroundColor: colors.mossDeep }} />
        </View>

        <View style={{ height: 5, flex: 1.3, backgroundColor: colors.mossDeep, borderRadius: 3, marginBottom: 16 }} />

        <View style={{ flex: 1, alignItems: 'center' }}>
          <View style={[styles.balanceAssiette, { borderColor: palette[4], justifyContent: 'flex-end' }]}>
            {poses.length === 0 && !promptData.droitConnu ? (
              <Text style={{ fontSize: 12, color: colors.ink, opacity: 0.5 }}>vide</Text>
            ) : (
              <View style={{ width: '100%', alignItems: 'center' }}>
                {poses.map((v, i) => (
                  <TrancheEmpilee key={i} valeur={v} toutesDenominations={denominations} disabled={answered !== null} onPress={() => retirerPoids(i)} palette={palette} />
                ))}
                {promptData.droitConnu > 0 && (
                  <View style={{
                    width: '86%', borderRadius: 6, backgroundColor: '#8A8A8A',
                    alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(0,0,0,0.2)',
                    marginTop: 2, paddingVertical: 4,
                  }}>
                    <Text style={{ fontWeight: '800', color: '#fff', fontSize: 11 }}>
                      🔒 déjà là : {formatPoidsValeur(promptData.droitConnu)}
                    </Text>
                  </View>
                )}
              </View>
            )}
          </View>
          <View style={{ width: 2, height: 16, backgroundColor: colors.mossDeep }} />
        </View>
      </Animated.View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10, marginBottom: 8 }}>
        <Text style={{ fontSize: 12, color: colors.ink, opacity: 0.7, textAlign: 'center' }}>
          Touche un poids posé pour le retirer
        </Text>
        {poses.length > 0 && answered === null && (
          <Pressable onPress={toutRetirer} style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.08)' }}>
            <Text style={{ fontSize: 12, fontWeight: '700', color: colors.ink }}>🧹 Tout retirer</Text>
          </Pressable>
        )}
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', maxWidth: 340 }}>
        {denominations.map((v) => (
          <PoidsBouton
            key={v}
            valeur={v}
            taille={tailleBoutonPoids(v, denominations)}
            disabled={answered !== null}
            onPress={() => ajouterPoids(v)}
            palette={palette}
          />
        ))}
      </View>

      <Pressable
        disabled={answered !== null}
        style={[styles.button, { minWidth: 180, marginTop: 12 }]}
        onPress={() => onOptionPress(Math.round(totalAjoute * 100) / 100)}
      >
        <Text style={styles.buttonText}>✅ C'est équilibré !</Text>
      </Pressable>
    </View>
  );
}

function BalancePrairieScreen({ route, navigation }) {
  return (
    <CalibratedChoiceGame
      route={route}
      navigation={navigation}
      jeuCode="balance_prairie"
      Character={Luma}
      jeuTitre="⚖️ La Balance de la Prairie"
      buildPrompt={buildEquilibrePrompt}
      maxRung={MAX_CONTENT_RUNG}
      customVisual={BalanceVisual}
    />
  );
}

// ============================================================
// Le Marché du Village — maths (rendre la monnaie)
// ============================================================
function buildMonnaiePrompt(d) {
  return {
    visual: `🛍️ Prix : ${d.prix}€     💶 Payé : ${d.paye}€`,
    promptText: 'Combien de monnaie faut-il rendre ?',
    speak: `Le prix est de ${d.prix} euros, on te donne ${d.paye} euros. Combien de monnaie faut-il rendre ?`,
    mandatorySpeak: false,
    options: d.options,
    correct: d.rendu,
  };
}

function MarcheVillageScreen({ route, navigation }) {
  return (
    <CalibratedChoiceGame
      route={route}
      navigation={navigation}
      jeuCode="marche_village"
      Character={Noisette}
      jeuTitre="💰 Le Marché du Village"
      buildPrompt={buildMonnaiePrompt}
      maxRung={MAX_CONTENT_RUNG}
    />
  );
}

// ============================================================
// Les Cachettes de Luma — maths (reperage sur une grille)
// Ecran autonome (pas le moteur ChoiceGameScreen partage) car la regle
// de progression est differente des autres jeux : ici, 2 reussites
// d'affilee font monter le cran IMMEDIATEMENT (pas besoin d'attendre
// la fin des 20 manches), pour une sensation tres reactive au niveau
// reel de l'enfant. 3 erreurs d'affilee font redescendre d'un cran.
// La grille grandit d'une case a chaque annee scolaire (etoile unique
// en MS/GS, etoiles colorees en CP/CE1, symboles varies en CE2).
// ============================================================
function buildCachettesQuestion(d) {
  if (d.etape === 'grille_couleur') {
    const labels = {
      ou_est_couleur_colonne: `À quelle colonne se trouve l'étoile ${d.cible} ?`,
      ou_est_couleur_ligne: `À quelle ligne se trouve l'étoile ${d.cible} ?`,
      couleur_en_colonne: `Quelle couleur est à la colonne ${d.cible} ?`,
      couleur_en_ligne: `Quelle couleur est à la ligne ${d.cible} ?`,
    };
    const txt = labels[d.question] ?? labels.ou_est_couleur_colonne;
    return { promptText: txt, speak: txt, options: d.options, correct: d.reponse };
  }
  if (d.etape === 'grille_symbole') {
    let txt;
    if (d.question === 'symbole_ligne_colonne') {
      txt = `Quel symbole est à la fois à la ligne ${d.cible.ligne} et à la colonne ${d.cible.colonne} ?`;
    } else {
      const sens = d.cible?.sens === 'haut' ? 'plus haut' : 'plus à gauche';
      txt = `Regarde bien : quel symbole est ${sens} que l'autre ?`;
    }
    return { promptText: txt, speak: txt, options: d.options, correct: d.reponse };
  }
  // Ancien format (MS/GS) : etoile unique, direction de comptage variee.
  const questions = {
    colonne: "À quelle colonne se trouve l'étoile (en partant de la gauche) ?",
    colonne_droite: "À quelle colonne se trouve l'étoile (en partant de la droite) ?",
    ligne: "À quelle ligne se trouve l'étoile (en partant du haut) ?",
    ligne_bas: "À quelle ligne se trouve l'étoile (en partant du bas) ?",
  };
  const txt = questions[d.question] ?? questions.colonne;
  return { promptText: txt, speak: txt, options: d.options, correct: d.reponse };
}

const CACHETTES_COULEURS_HEX = { rouge: '#E5533D', bleu: '#3D7FE5', vert: '#3DAE5C' };

function CachettesGridVisual({ d }) {
  const { width } = useWindowDimensions();
  if (d.etape === 'grille') {
    // Ancien format : grille texte (emoji ASCII) a parser.
    const lignes = d.grille.split('\n').map((l) => Array.from(l));
    const taille = lignes.length;
    const cell = Math.min(40, Math.floor((width - 64) / taille));
    return (
      <View style={{ alignSelf: 'center' }}>
        {lignes.map((row, ri) => (
          <View key={ri} style={{ flexDirection: 'row' }}>
            {row.map((ch, ci) => (
              <View key={ci} style={[styles.cachettesCell, { width: cell, height: cell }]}>
                {ch === '⭐' ? <Text style={{ fontSize: cell * 0.55 }}>⭐</Text> : null}
              </View>
            ))}
          </View>
        ))}
      </View>
    );
  }

  const taille = d.taille ?? 5;
  const marqueurs = d.marqueurs ?? [];
  const cell = Math.min(48, Math.floor((width - 64) / taille));
  return (
    <View style={{ alignSelf: 'center' }}>
      {Array.from({ length: taille }).map((_, ri) => (
        <View key={ri} style={{ flexDirection: 'row' }}>
          {Array.from({ length: taille }).map((_, ci) => {
            const r = ri + 1, c = ci + 1;
            const m = marqueurs.find((mk) => mk.ligne === r && mk.colonne === c);
            const bg = m && d.etape === 'grille_couleur' ? CACHETTES_COULEURS_HEX[m.couleur] : null;
            return (
              <View key={ci} style={[styles.cachettesCell, { width: cell, height: cell }, bg ? { backgroundColor: bg } : null]}>
                {m && d.etape === 'grille_symbole' ? <Text style={{ fontSize: cell * 0.5 }}>{m.symbole}</Text> : null}
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const CACHETTES_TOTAL_ROUNDS = 8;

function CachettesLumaScreen({ route, navigation }) {
  useEffect(() => { stopBgMusic(); }, []); // pas de musique pendant les jeux, pour la concentration

  const { profil } = route.params;
  const cachettesMaxRung = rungFromGradeAndPalier('cm2', 3);
  const [loading, setLoading] = useState(true);
  const [miniJeuId, setMiniJeuId] = useState(null);
  const [rung, setRung] = useState(() => rungFromGradeAndPalier(profil.niveau_defaut, 1));
  const toastNiveau = useNiveauSuperieurDetector(rung, miniJeuId, profil.id);
  const [round, setRound] = useState(1);
  const [promptData, setPromptData] = useState(null); // { d, ...question }
  const [optionsOrder, setOptionsOrder] = useState([]);
  const [answered, setAnswered] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [sessionDone, setSessionDone] = useState(false);
  const [sessionSummary, setSessionSummary] = useState(null);
  const startRungRef = useRef(rung);
  const successStreak = useRef(0);
  const wrongStreak = useRef(0);
  const errorsTotal = useRef(0);
  const shownIds = useRef(new Set());
  const startedAt = useRef(Date.now());
  const roundStartedAt = useRef(Date.now());

  const loadRound = useCallback(async (jeuId, currentRung) => {
    setLoading(true);
    setAnswered(null);
    setFeedback(null);
    const { niveau, palier } = gradeAndPalierFromRung(currentRung);

    async function fetchFor(withPalier) {
      let query = supabase
        .from('contenu_mini_jeu')
        .select('id, donnees')
        .eq('mini_jeu_id', jeuId)
        .eq('niveau', niveau)
        .eq('actif', true);
      if (withPalier) query = query.eq('palier', palier);
      const { data } = await query.limit(60);
      return data ?? [];
    }
    let data = await fetchFor(true);
    if (data.length === 0) data = await fetchFor(false);

    let pool = data.filter((r) => !shownIds.current.has(r.id));
    if (pool.length === 0) {
      shownIds.current.clear();
      pool = data;
    }
    const pick = pool[Math.floor(Math.random() * pool.length)];
    if (!pick) {
      setLoading(false);
      setPromptData(null);
      return;
    }
    shownIds.current.add(pick.id);
    const q = buildCachettesQuestion(pick.donnees);
    setPromptData({ d: pick.donnees, ...q });
    setOptionsOrder(shuffle(q.options));
    setLoading(false);
    roundStartedAt.current = Date.now();
  }, []);

  useEffect(() => {
    (async () => {
      const { data: jeu } = await supabase.from('mini_jeux').select('id').eq('code', 'cachettes_luma').single();
      if (!jeu) return;
      setMiniJeuId(jeu.id);
      const { data: prog } = await supabase
        .from('progression')
        .select('palier_actuel')
        .eq('profil_id', profil.id)
        .eq('mini_jeu_id', jeu.id)
        .maybeSingle();
      const startRung = Math.min(cachettesMaxRung, prog?.palier_actuel ?? rungFromGradeAndPalier(profil.niveau_defaut, 1));
      startRungRef.current = startRung;
      setRung(startRung);
      loadRound(jeu.id, startRung);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profil.id]);

  useEffect(() => {
    if (!promptData?.speak) return;
    speakSmart(promptData.speak);
  }, [promptData]);

  async function finishSession(finalRung) {
    const durationSeconds = Math.round((Date.now() - startedAt.current) / 1000);
    const direction = finalRung > startRungRef.current ? 'up' : finalRung < startRungRef.current ? 'down' : 'same';
    const raison = direction === 'up'
      ? (errorsTotal.current === 0 ? 'parfait_rapide' : 'parfait_lent')
      : direction === 'down'
        ? 'erreurs_beaucoup'
        : 'erreurs_quelques';

    const summary = await completeSession({
      profil, miniJeuId, currentRung: startRungRef.current, maxRung: cachettesMaxRung,
      erreursTotal: errorsTotal.current,
      dureeSecondes: durationSeconds,
      totalRounds: CACHETTES_TOTAL_ROUNDS,
      startedAt: startedAt.current,
      tempsMoyenParManche: Math.round(durationSeconds / CACHETTES_TOTAL_ROUNDS),
      precomputedRung: { newRung: finalRung, direction, raison },
    });
    setSessionSummary(summary);
    setSessionDone(true);
  }

  function onOptionPress(value) {
    if (!promptData || answered !== null) return;
    const isCorrect = reponsesEquivalentes(value, promptData.correct);
    setAnswered(value);

    let nextRung = rung;
    if (isCorrect) {
      setFeedback('Bravo !');
      wrongStreak.current = 0;
      successStreak.current += 1;
      if (successStreak.current >= 2) {
        nextRung = Math.min(cachettesMaxRung, rung + 1);
        successStreak.current = 0;
      }
    } else {
      setFeedback('On regarde bien...');
      errorsTotal.current += 1;
      successStreak.current = 0;
      wrongStreak.current += 1;
      if (wrongStreak.current >= 3) {
        nextRung = Math.max(1, rung - 1);
        wrongStreak.current = 0;
      }
    }

    setTimeout(async () => {
      setFeedback(null);
      if (nextRung !== rung) setRung(nextRung);
      if (round >= CACHETTES_TOTAL_ROUNDS) {
        await finishSession(nextRung);
      } else {
        setRound((r) => r + 1);
        loadRound(miniJeuId, nextRung);
      }
    }, 900);
  }

  if (sessionDone) {
    return (
      <SessionEndScreen
        profil={profil}
        summary={sessionSummary}
        navigation={navigation}
        onContinue={() => {
          setSessionDone(false);
          errorsTotal.current = 0;
          startRungRef.current = rung;
          startedAt.current = Date.now();
          setRound(1);
          loadRound(miniJeuId, rung);
        }}
      />
    );
  }

  if (loading || !promptData) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.mossDeep} />
      </View>
    );
  }

  const isColorAnswer = promptData.d.etape === 'grille_couleur' && CACHETTES_COULEURS_HEX[promptData.options[0]] != null;

  return (
    <ScrollView contentContainerStyle={[styles.gameScreenScroll, { backgroundColor: themeBgForGame('cachettes_luma') }]}>
      <View style={styles.topBar}>
        <Pressable onPress={() => navigation.goBack()}>
          <Text style={styles.back}>‹</Text>
        </Pressable>
        <Text style={styles.gameTitle}>🗺️ Les Cachettes de Luma</Text>
        <Text style={styles.roundLabel}>{round}/{CACHETTES_TOTAL_ROUNDS}</Text>
      </View>

      <NiveauBadge rung={rung} />
      {toastNiveau != null && <NiveauSuperieurToast rung={toastNiveau} />}

      <View style={styles.gameCharacter}>
        <BouncingWrap><Luma size={48} /></BouncingWrap>
      </View>

      <CachettesGridVisual d={promptData.d} />

      <View style={styles.promptZone}>
        <Text style={styles.promptText}>{promptData.promptText}</Text>
        <Pressable style={styles.listenButton} onPress={() => speakSmart(promptData.speak)}>
          <Text style={styles.listenText}>🎤 Écouter</Text>
        </Pressable>
      </View>

      {feedback && (
        <PopIn key={feedback + round}>
          <Text style={[styles.feedback, feedback === 'Bravo !' ? styles.feedbackSuccess : styles.feedbackError]}>
            {feedback}
          </Text>
        </PopIn>
      )}

      <View style={styles.answerZone}>
        <Text style={styles.answerZoneLabel}>Ta réponse</Text>
        <View style={styles.stonesWrap}>
          {optionsOrder.map((option, i) => {
            const isAnswered = answered !== null;
            const isThisAnswer = isAnswered && reponsesEquivalentes(option, answered);
            const isThisCorrect = reponsesEquivalentes(option, promptData.correct);
            const bg = isColorAnswer ? CACHETTES_COULEURS_HEX[option] : STONE_COLORS[i % STONE_COLORS.length];
            return (
              <Pressable
                key={i}
                disabled={isAnswered}
                onPress={() => onOptionPress(option)}
                hitSlop={14}
                style={[
                  styles.optionButton,
                  { backgroundColor: bg },
                  isAnswered && isThisCorrect && styles.optionCorrect,
                  isAnswered && isThisAnswer && !isThisCorrect && styles.optionWrong,
                ]}
              >
                {!isColorAnswer && (
                  <Text style={[styles.optionText, String(option).length <= 4 && styles.optionTextIcon]}>
                    {String(option)}
                  </Text>
                )}
              </Pressable>
            );
          })}
        </View>
      </View>
    </ScrollView>
  );
}

// ============================================================
// Test de calibrage initial : au tout premier lancement d'un jeu
// (aucune progression sauvegardee pour ce profil sur ce jeu), propose
// 4 questions couvrant facile a tres difficile pour choisir un point
// de depart plus juste que le seul niveau scolaire par defaut. Ce
// n'est jamais note ni presente comme un echec possible - juste une
// petite decouverte avant de commencer a jouer pour de vrai.
// ============================================================
// Calibrage adaptatif : au lieu de 4 crans fixes espaces largement, on
// monte le niveau rapidement (jusqu'a 4 manches) en sautant de plus en
// plus de crans a chaque reussite facile, jusqu'a detecter soit une
// mauvaise reponse, soit une reponse correcte mais nettement plus lente
// que les precedentes (signe de reflexion) - garde en memoire a titre
// informatif seulement : cela n'a jamais d'impact sur la montee ou la
// descente elle-meme. Seules les ERREURS determinent le plafond puis la
// redescente : on ne veut surtout pas qu'un enfant se sente presse ou
// stresse par un chronometre, ce n'est pas ce qui compte pour situer son
// niveau. Une fois le plafond trouve, on redescend d'un cran ou deux
// (jusqu'a 3 manches de plus) pour confirmer le vrai point d'equilibre.
// Au total, jamais plus de 7 manches, au lieu de dizaines de sessions
// pour y arriver naturellement - trouve rapidement le niveau reel plutot
// que de faire s'ennuyer un enfant deja a l'aise.
const CALIBRAGE_SAUTS_MONTEE = [2, 4, 6, 6];

// Signe distinctif : un badge orange bien visible tant que la partie est un
// TEST DE NIVEAU (calibrage), pour la reconnaitre d'un coup d'oeil.
function TestNiveauPill() {
  return (
    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}>
      <View style={{ backgroundColor: '#F28C28', borderRadius: 99, paddingHorizontal: 12, paddingVertical: 5, borderWidth: 2, borderColor: '#B85F00' }}>
        <Text style={{ color: '#fff', fontWeight: '900', fontSize: 14, letterSpacing: 0.5 }}>🔍 TEST DE NIVEAU</Text>
      </View>
    </View>
  );
}

// Elements visuels d'une question (icone, ligne d'emojis, texte a lire...) :
// partages entre le jeu normal et le test de calibrage, pour que la question
// soit identique (sinon il manque l'enonce, ex. prix/paye du marche).
function PromptExtras({ promptData, customVisual }) {
  return (
    <>
        {promptData.icon ? <Text style={styles.icon}>{promptData.icon}</Text> : null}
        {promptData.visual && !customVisual ? <Text style={styles.visualRow}>{promptData.visual}</Text> : null}
        {promptData.emojiCount != null ? (
          <View style={{ marginBottom: 10 }}>
            {promptData.emojiDistracteurIcon ? (
              <EmojiCountRowMixed
                count={promptData.emojiCount}
                emoji={promptData.emojiIcon ?? '🍎'}
                distracteurCount={promptData.emojiDistracteurCount}
                distracteurEmoji={promptData.emojiDistracteurIcon}
                size={30}
              />
            ) : (
              <EmojiCountRow count={promptData.emojiCount} emoji={promptData.emojiIcon ?? '🍎'} size={30} />
            )}
          </View>
        ) : null}
        {promptData.emojiSplit ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 18, justifyContent: 'center', marginBottom: 10 }}>
            <View style={{ maxWidth: '42%' }}>
              <EmojiCountRow count={promptData.emojiSplit[0]} emoji={promptData.emojiIcon ?? '🍎'} size={26} />
            </View>
            <View style={{ maxWidth: '42%' }}>
              <EmojiCountRow count={promptData.emojiSplit[1]} emoji={promptData.emojiIcon ?? '🍎'} size={26} />
            </View>
          </View>
        ) : null}
        {promptData.emojiCompare ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'center', alignItems: 'center', marginBottom: 10 }}>
            <View style={{ maxWidth: '40%' }}>
              <EmojiCountRow count={promptData.emojiCompare[0]} emoji={promptData.emojiIcon ?? '🍎'} size={22} />
            </View>
            <Text style={{ fontWeight: '800', color: colors.mossDeep }}>VS</Text>
            <View style={{ maxWidth: '40%' }}>
              <EmojiCountRow count={promptData.emojiCompare[1]} emoji={promptData.emojiIcon ?? '🍎'} size={22} />
            </View>
          </View>
        ) : null}
        {promptData.texteAffiche ? (
          <View style={styles.readingBox}>
            <Text style={styles.readingText}>{promptData.texteAffiche}</Text>
          </View>
        ) : null}
    </>
  );
}

function CalibrationTest({ profil, jeuCode, jeuTitre, Character, buildPrompt, maxRung, onDone, customVisual, singleLineOptions, uniformOptions }) {
  useEffect(() => { stopBgMusic(); }, []); // pas de musique pendant les jeux, pour la concentration
  const [promptData, setPromptData] = useState(null);
  const [optionsOrder, setOptionsOrder] = useState([]);
  const [answered, setAnswered] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [loading, setLoading] = useState(true);
  const [roundIndex, setRoundIndex] = useState(0);
  const miniJeuIdRef = useRef(null);
  const currentRungRef = useRef(1);
  const phaseRef = useRef('montee'); // 'montee' | 'descente'
  const roundsMonteeRef = useRef(0);
  const roundsDescenteRef = useRef(0);
  const roundStartRef = useRef(Date.now());

  const loadRound = useCallback(async (jeuId, rung) => {
    setLoading(true);
    setAnswered(null);
    setFeedback(null);
    const { niveau, palier } = gradeAndPalierFromRung(rung);

    async function fetchFor(withPalier) {
      let query = supabase
        .from('contenu_mini_jeu')
        .select('id, donnees')
        .eq('mini_jeu_id', jeuId)
        .eq('niveau', niveau)
        .eq('actif', true);
      if (withPalier) query = query.eq('palier', palier);
      const { data } = await query.limit(30);
      return data ?? [];
    }
    let data = await fetchFor(true);
    if (data.length === 0) data = await fetchFor(false);

    if (data.length === 0) {
      // Pas de contenu a ce cran precis : on s'arrete la, c'est deja une
      // bonne estimation du niveau.
      onDone(Math.min(maxRung, Math.max(1, rung)));
      return;
    }
    const pick = data[Math.floor(Math.random() * data.length)];
    const prompt = buildPrompt(pick.donnees);
    setPromptData(prompt);
    setOptionsOrder(shuffle(prompt.options));
    roundStartRef.current = Date.now();
    setLoading(false);
  }, [buildPrompt, maxRung, onDone]);

  useEffect(() => {
    (async () => {
      const { data: jeu } = await supabase.from('mini_jeux').select('id').eq('code', jeuCode).single();
      if (!jeu) {
        onDone(rungFromGradeAndPalier(profil.niveau_defaut, 1));
        return;
      }
      miniJeuIdRef.current = jeu.id;
      const base = Math.min(maxRung, rungFromGradeAndPalier(profil.niveau_defaut, 1));
      currentRungRef.current = base;
      await loadRound(jeu.id, base);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!promptData) return;
    speakSmart(promptData.promptText);
  }, [promptData]);

  function onOptionPress(value) {
    if (!promptData || answered !== null) return;
    const isCorrect = reponsesEquivalentes(value, promptData.correct);
    setAnswered(value);
    if (isCorrect) setFeedback('Bravo !');
    // Pas de "Faux" affiche : c'est un test neutre pour trouver le bon
    // point de depart, jamais presente comme un echec a l'enfant.

    // Seule l'erreur determine le plafond - le temps de reponse n'a
    // aucune influence ici, pour ne jamais mettre l'enfant sous pression.
    const estDifficile = !isCorrect;

    setTimeout(() => {
      setRoundIndex((i) => i + 1);

      if (phaseRef.current === 'montee') {
        roundsMonteeRef.current += 1;
        if (estDifficile) {
          // Plafond trouve : on bascule en descente fine pour confirmer
          // le vrai point d'equilibre, 2 crans plus bas pour commencer.
          phaseRef.current = 'descente';
          currentRungRef.current = Math.max(1, currentRungRef.current - 2);
          loadRound(miniJeuIdRef.current, currentRungRef.current);
          return;
        }
        if (roundsMonteeRef.current >= 4) {
          // 4 manches faciles d'affilee sans jamais buter : l'enfant
          // maitrise deja tres bien, pas besoin d'aller plus loin.
          onDone(Math.min(maxRung, currentRungRef.current));
          return;
        }
        const saut = CALIBRAGE_SAUTS_MONTEE[roundsMonteeRef.current] ?? 6;
        currentRungRef.current = Math.min(maxRung, currentRungRef.current + saut);
        loadRound(miniJeuIdRef.current, currentRungRef.current);
        return;
      }

      // Phase de descente.
      roundsDescenteRef.current += 1;
      if (!estDifficile) {
        // Point d'equilibre trouve : l'enfant est a l'aise ici.
        onDone(Math.min(maxRung, currentRungRef.current));
        return;
      }
      if (roundsDescenteRef.current >= 3) {
        // 3 essais en descente : on s'arrete la, meme si encore difficile.
        onDone(Math.min(maxRung, currentRungRef.current));
        return;
      }
      currentRungRef.current = Math.max(1, currentRungRef.current - 2);
      loadRound(miniJeuIdRef.current, currentRungRef.current);
    }, 900);
  }

  if (loading || !promptData) {
    return (
      <View style={styles.center}>
        <BouncingWrap><Noisette size={72} /></BouncingWrap>
        <Text style={{ fontSize: 16, fontWeight: '700', color: colors.mossDeep, marginTop: 12, textAlign: 'center', paddingHorizontal: 24 }}>
          On découvre ensemble ton niveau…
        </Text>
        <ActivityIndicator color={colors.mossDeep} style={{ marginTop: 12 }} />
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={[styles.gameScreenScroll, { backgroundColor: themeBgForGame(jeuCode) }]}>
      <View style={styles.topBar}>
        <TestNiveauPill />
        <Text style={styles.roundLabel}>Manche {roundIndex + 1}</Text>
      </View>

      {Character ? (
        <View style={styles.gameCharacter}>
          <BouncingWrap><Character size={48} /></BouncingWrap>
        </View>
      ) : null}

      <View style={styles.promptZone}>
        <PromptExtras promptData={promptData} customVisual={customVisual} />
        <Text style={styles.promptText}>{promptData.promptText}</Text>
        <Pressable
          style={styles.listenButton}
          onPress={() => promptData.soundEffect ? playSoundEffect(promptData.soundEffect) : speakSmart(promptData.speak || promptData.promptText)}
        >
          <Text style={styles.listenText}>🎤 Écouter</Text>
        </Pressable>
      </View>

      {feedback && (
        <PopIn key={feedback + step}>
          <Text style={[styles.feedback, styles.feedbackSuccess]}>{feedback}</Text>
        </PopIn>
      )}

      <View style={styles.answerZone}>
        <Text style={styles.answerZoneLabel}>Ta réponse</Text>
        <View style={styles.stonesWrap}>
          {optionsOrder.map((option, i) => {
            const isAnswered = answered !== null;
            const isThisAnswer = isAnswered && reponsesEquivalentes(option, answered);
            const isThisCorrect = reponsesEquivalentes(option, promptData.correct);
            const bg = STONE_COLORS[i % STONE_COLORS.length];
            const estUnEmojiSeul = String(option).length <= 4;
            return (
              <Pressable
                key={i}
                disabled={isAnswered}
                onPress={() => onOptionPress(option)}
                hitSlop={14}
                style={[
                  styles.optionButton,
                  { backgroundColor: bg },
                  isAnswered && isThisAnswer && isThisCorrect && styles.optionCorrect,
                ]}
              >
                <Text
                  style={uniformOptions ? [styles.optionText, { fontSize: uniformOptionFontSize(option) }] : [styles.optionText, estUnEmojiSeul && styles.optionTextIcon]}
                  numberOfLines={singleLineOptions ? 1 : 2}
                  adjustsFontSizeToFit
                  minimumFontScale={uniformOptions ? 0.75 : singleLineOptions ? 0.5 : 0.7}
                >
                  {String(option)}
                </Text>
                <Pressable
                  style={[styles.optionListenBtn, estUnEmojiSeul && styles.optionListenBtnBas]}
                  onPress={() => speakPhonemeOuTexte(String(option))}
                  hitSlop={10}
                >
                  <Text style={{ fontSize: 15 }}>🎤</Text>
                </Pressable>
              </Pressable>
            );
          })}
        </View>
      </View>
    </ScrollView>
  );
}

// ============================================================
// ============================================================
// Enveloppe generique : ajoute le test de calibrage initial (voir
// CalibrationTest ci-dessus) autour de n'importe quel jeu base sur
// ChoiceGameScreen, sans dupliquer la logique de verification de
// progression dans chaque ecran de jeu. Le calibrage ne se declenche
// qu'une seule fois, au tout premier lancement (aucune ligne dans
// "progression" pour ce profil sur ce jeu) ; ensuite, comportement
// inchange.
// ============================================================
function CalibratedChoiceGame({ route, navigation, jeuCode, jeuTitre, buildPrompt, Character, maxRung, themeFilter, singleLineOptions, uniformOptions, customVisual }) {
  const { profil } = route.params;
  const effectiveMaxRung = maxRung ?? MAX_CONTENT_RUNG;
  // 'checking' : on verifie s'il existe deja une progression pour ce
  // profil sur ce jeu ; 'calibration' : premiere fois, on propose le
  // test de niveau ; 'play' : le jeu demarre normalement.
  const [phase, setPhase] = useState('checking');
  const [forcedStartRung, setForcedStartRung] = useState(null);
  const miniJeuIdRef = useRef(null);

  useEffect(() => {
    setPhase('checking');
    setForcedStartRung(null);
    (async () => {
      const { data: jeu } = await supabase.from('mini_jeux').select('id').eq('code', jeuCode).single();
      if (!jeu) { setPhase('play'); return; }
      miniJeuIdRef.current = jeu.id;
      const { data: prog } = await supabase
        .from('progression')
        .select('palier_actuel')
        .eq('profil_id', profil.id)
        .eq('mini_jeu_id', jeu.id)
        .maybeSingle();
      setPhase(prog ? 'play' : 'calibration');
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profil.id, jeuCode]);

  if (phase === 'checking') {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.mossDeep} />
      </View>
    );
  }

  if (phase === 'calibration') {
    return (
      <CalibrationTest
        profil={profil}
        jeuCode={jeuCode}
        jeuTitre={jeuTitre}
        Character={Character}
        buildPrompt={buildPrompt}
        maxRung={effectiveMaxRung}
        singleLineOptions={singleLineOptions}
        uniformOptions={uniformOptions}
        onDone={async (startRung) => {
          // Sauvegarde immediate : si l'enfant quitte avant la fin de la
          // toute premiere session (les 20 manches), le calibrage ne doit
          // pas se redeclencher au prochain lancement.
          if (miniJeuIdRef.current) {
            try {
              await supabase.from('progression').upsert(
                {
                  profil_id: profil.id,
                  mini_jeu_id: miniJeuIdRef.current,
                  palier_actuel: startRung,
                  details: { streak: 0 },
                  temps_reference_secondes: null,
                  echecs_consecutifs: 0,
                },
                { onConflict: 'profil_id,mini_jeu_id' }
              );
            } catch (e) {
              // Non bloquant : le jeu demarre quand meme au bon niveau
              // pour cette session, meme si la sauvegarde a echoue.
            }
          }
          setForcedStartRung(startRung);
          setPhase('play');
        }}
      />
    );
  }

  return (
    <ChoiceGameScreen
      route={route}
      navigation={navigation}
      jeuCode={jeuCode}
      Character={Character}
      jeuTitre={jeuTitre}
      buildPrompt={buildPrompt}
      maxRung={maxRung}
      themeFilter={themeFilter}
      singleLineOptions={singleLineOptions}
      uniformOptions={uniformOptions}
      forcedStartRung={forcedStartRung}
      customVisual={customVisual}
      onRequestRecalibrate={() => {
        Alert.alert(
          'Refaire le calibrage ?',
          "On va reposer quelques questions pour retrouver le bon niveau. C'est rapide !",
          [
            { text: 'Annuler', style: 'cancel' },
            { text: 'Oui, on y va !', onPress: () => setPhase('calibration') },
          ]
        );
      }}
    />
  );
}

// Le Corps Humain — sciences (questions sur le corps humain)
// ============================================================
function buildCorpsHumainPrompt(d) {
  return {
    promptText: d.question,
    speak: d.question,
    mandatorySpeak: false,
    options: d.options,
    correct: d.reponse,
  };
}

// ============================================================
// Jeu bonus de la zone "Jardin" (sciences), debloque quand tous les
// jeux de la zone atteignent 50% de leur niveau max (voir
// checkZoneBonusUnlock). Mecanique differente des autres jeux : des
// indices se revelent un par un sur un mystere (animal, plante...),
// l'enfant peut deviner des le premier indice (plus valorisant) ou en
// demander d'autres pour etre plus sur (plus facile).
// ============================================================
function IndicesJardinScreen({ route, navigation }) {
  useEffect(() => { stopBgMusic(); }, []); // pas de musique pendant les jeux, pour la concentration

  const { profil } = route.params;
  const gameMaxRung = rungFromGradeAndPalier('6e', 3); // retour de Thierry : plafond releve, cm2 etait atteint trop vite par certains enfants
  const [loading, setLoading] = useState(true);
  const [miniJeuId, setMiniJeuId] = useState(null);
  const [rung, setRung] = useState(() => rungFromGradeAndPalier(profil.niveau_defaut, 1));
  const toastNiveau = useNiveauSuperieurDetector(rung, miniJeuId, profil.id);
  const [round, setRound] = useState(1);
  const [mystere, setMystere] = useState(null);
  const [revealedCount, setRevealedCount] = useState(1);
  const [optionsOrder, setOptionsOrder] = useState([]);
  const [answered, setAnswered] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [sessionDone, setSessionDone] = useState(false);
  const [sessionSummary, setSessionSummary] = useState(null);
  const errorsTotal = useRef(0);
  const startedAt = useRef(Date.now());
  const shownIds = useRef(new Set());

  const loadRound = useCallback(async (jeuId, effectiveRung) => {
    setLoading(true);
    setAnswered(null);
    setFeedback(null);
    setRevealedCount(1);
    const { niveau, palier } = gradeAndPalierFromRung(effectiveRung);

    async function fetchFor(withPalier) {
      let query = supabase
        .from('contenu_mini_jeu')
        .select('id, donnees')
        .eq('mini_jeu_id', jeuId)
        .eq('niveau', niveau)
        .eq('actif', true);
      if (withPalier) query = query.eq('palier', palier);
      const { data } = await query.limit(60);
      return data ?? [];
    }
    let data = await fetchFor(true);
    if (data.length === 0) data = await fetchFor(false);

    let pool = data.filter((r) => !shownIds.current.has(r.id));
    if (pool.length === 0) {
      shownIds.current.clear();
      pool = data;
    }
    const pick = pool[Math.floor(Math.random() * pool.length)];
    if (!pick) {
      setLoading(false);
      setMystere(null);
      return;
    }
    shownIds.current.add(pick.id);
    setMystere(pick.donnees);
    setOptionsOrder(shuffle(pick.donnees.options));
    setLoading(false);
  }, []);

  useEffect(() => {
    (async () => {
      const { data: jeu } = await supabase.from('mini_jeux').select('id').eq('code', 'indices_jardin').single();
      if (!jeu) return;
      setMiniJeuId(jeu.id);
      const { data: prog } = await supabase
        .from('progression')
        .select('palier_actuel')
        .eq('profil_id', profil.id)
        .eq('mini_jeu_id', jeu.id)
        .maybeSingle();
      const startRung = Math.min(gameMaxRung, prog?.palier_actuel ?? rungFromGradeAndPalier(profil.niveau_defaut, 1));
      setRung(startRung);
      loadRound(jeu.id, rungWithSessionRamp(startRung, 1, TOTAL_ROUNDS, gameMaxRung));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profil.id]);

  useEffect(() => {
    if (!mystere) return;
    speakSmart(mystere.indices[0]);
  }, [mystere]);

  function revealNextClue() {
    if (!mystere || answered !== null || revealedCount >= mystere.indices.length) return;
    const next = revealedCount + 1;
    setRevealedCount(next);
    speakSmart(mystere.indices[next - 1]);
  }

  async function finishSession() {
    const durationSeconds = Math.round((Date.now() - startedAt.current) / 1000);
    const summary = await completeSession({
      profil, miniJeuId, currentRung: rung,
      erreursTotal: errorsTotal.current,
      dureeSecondes: durationSeconds,
      totalRounds: TOTAL_ROUNDS,
      startedAt: startedAt.current,
      tempsMoyenParManche: Math.round(durationSeconds / TOTAL_ROUNDS),
      maxRung: gameMaxRung,
    });
    setSessionSummary(summary);
    setSessionDone(true);
  }

  function onOptionPress(value) {
    if (!mystere || answered !== null) return;
    const isCorrect = reponsesEquivalentes(value, mystere.cible);
    setAnswered(value);
    if (isCorrect) {
      setFeedback(revealedCount <= 2 ? 'Bravo, trouvé en un rien de temps !' : 'Bravo, tu as trouvé !');
    } else {
      errorsTotal.current += 1;
      setFeedback(`Ce n'était pas ça... c'était ${mystere.cible} !`);
    }
    setTimeout(async () => {
      if (round >= TOTAL_ROUNDS) {
        await finishSession();
      } else {
        const nextRound = round + 1;
        setRound(nextRound);
        loadRound(miniJeuId, rungWithSessionRamp(rung, nextRound, TOTAL_ROUNDS, gameMaxRung));
      }
    }, 1400);
  }

  if (sessionDone) {
    return (
      <SessionEndScreen
        profil={profil}
        summary={sessionSummary}
        navigation={navigation}
        onContinue={() => {
          const newRung = sessionSummary?.newRung ?? rung;
          setSessionDone(false);
          errorsTotal.current = 0;
          startedAt.current = Date.now();
          setRound(1);
          setRung(newRung);
          loadRound(miniJeuId, rungWithSessionRamp(newRung, 1, TOTAL_ROUNDS, gameMaxRung));
        }}
      />
    );
  }

  if (loading || !mystere) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.mossDeep} />
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={[styles.gameScreenScroll, { backgroundColor: themeBgForGame('indices_jardin') }]}>
      <View style={styles.topBar}>
        <Pressable onPress={() => navigation.goBack()}>
          <Text style={styles.back}>‹</Text>
        </Pressable>
        <Text style={styles.gameTitle}>🕵️ Les Indices du Jardin</Text>
        <Text style={styles.roundLabel}>{round}/{TOTAL_ROUNDS}</Text>
      </View>

      <NiveauBadge rung={rung} />
      {toastNiveau != null && <NiveauSuperieurToast rung={toastNiveau} />}

      <View style={styles.gameCharacter}>
        <BouncingWrap><Noisette size={48} /></BouncingWrap>
      </View>

      <View style={styles.promptZone}>
        {Array.from({ length: revealedCount }).map((_, i) => (
          <Text key={i} style={[styles.promptText, { marginBottom: 4 }]}>🔍 {mystere.indices[i]}</Text>
        ))}
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
          <Pressable style={styles.listenButton} onPress={() => speakSmart(mystere.indices[revealedCount - 1])}>
            <Text style={styles.listenText}>🎤 Réécouter</Text>
          </Pressable>
          {revealedCount < mystere.indices.length && answered === null && (
            <Pressable style={styles.listenButton} onPress={revealNextClue}>
              <Text style={styles.listenText}>➕ Encore un indice</Text>
            </Pressable>
          )}
        </View>
      </View>

      {feedback && (
        <PopIn key={feedback + round}>
          <Text style={[styles.feedback, reponsesEquivalentes(answered, mystere.cible) ? styles.feedbackSuccess : styles.feedbackError]}>
            {feedback}
          </Text>
        </PopIn>
      )}

      <View style={styles.answerZone}>
        <Text style={styles.answerZoneLabel}>Qui suis-je ?</Text>
        <View style={styles.stonesWrap}>
          {optionsOrder.map((option, i) => {
            const isAnswered = answered !== null;
            const isThisCorrect = reponsesEquivalentes(option, mystere.cible);
            return (
              <Pressable
                key={i}
                disabled={isAnswered}
                onPress={() => onOptionPress(option)}
                hitSlop={14}
                style={[
                  styles.optionButton,
                  { backgroundColor: STONE_COLORS[i % STONE_COLORS.length] },
                  isAnswered && isThisCorrect && styles.optionCorrect,
                  isAnswered && reponsesEquivalentes(answered, option) && !isThisCorrect && styles.optionWrong,
                ]}
              >
                <Text style={styles.optionText}>{option}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </ScrollView>
  );
}


function CorpsHumainScreen({ route, navigation }) {
  return (
    <CalibratedChoiceGame
      route={route}
      navigation={navigation}
      jeuCode="corps_humain"
      Character={Maestro}
      jeuTitre="🫀 Le Corps Humain"
      buildPrompt={buildCorpsHumainPrompt}
      maxRung={rungFromGradeAndPalier('cm2', 3)}
    />
  );
}

// ============================================================
// La Ronde des Lucioles — memoire/ecoute (associer un son a une image)
// ============================================================
function buildLuciolesPrompt(d) {
  return {
    promptText: 'Écoute bien et trouve la bonne image !',
    speak: d.son,
    mandatorySpeak: true, // aucune image ne represente le son avant de choisir
    options: d.options,
    correct: d.cible,
    // Vrai bruit d'animal enregistre, si disponible pour cette reponse -
    // remplace alors la devinette parlee par le son reel, bien plus parlant.
    soundEffect: LUCIOLES_SOUNDS[d.cible] ?? null,
  };
}

function RondeLuciolesScreen({ route, navigation }) {
  return (
    <CalibratedChoiceGame
      route={route}
      navigation={navigation}
      jeuCode="ronde_lucioles"
      Character={Maestro}
      jeuTitre="🎧 La Ronde des Lucioles"
      buildPrompt={buildLuciolesPrompt}
      maxRung={MAX_CONTENT_RUNG}
    />
  );
}

// ============================================================
// Le Tri du Village — logique : classer des objets dans la bonne
// categorie (toucher un objet, puis toucher sa case). Mecanique
// differente : deux etapes de toucher plutot qu'un seul choix.
// ============================================================
function TriVillageScreen({ route, navigation }) {
  const memosConfig = useRef(null);
  useEffect(() => { fetchMemosConfig(route.params.profil.famille_id).then((cfg) => { memosConfig.current = cfg; }); }, []);
  useEffect(() => { stopBgMusic(); }, []); // pas de musique pendant les jeux, pour la concentration

  const { profil } = route.params;
  const [loading, setLoading] = useState(true);
  const [miniJeuId, setMiniJeuId] = useState(null);
  const [rung, setRung] = useState(() => rungFromGradeAndPalier(profil.niveau_defaut, 1));
  const toastNiveau = useNiveauSuperieurDetector(rung, miniJeuId, profil.id);
  const [categories, setCategories] = useState([]);
  const [pool, setPool] = useState([]);
  const [selected, setSelected] = useState(null);
  const [placedCount, setPlacedCount] = useState(0);
  const [totalItems, setTotalItems] = useState(0);
  const [sessionDone, setSessionDone] = useState(false);
  const [sessionSummary, setSessionSummary] = useState(null);
  const errorsTotal = useRef(0);
  const startedAt = useRef(Date.now());
  const nextRungRef = useRef(null);
  const gameMaxRung = rungFromGradeAndPalier('6e', 3); // retour de Thierry : plafond releve, cm2 etait atteint trop vite par certains enfants

  // Calibrage adaptatif : chaque exercice complet de tri (tous les objets
  // ranges sans aucune erreur) compte comme une "manche" reussie. Seules
  // les erreurs determinent la montee/descente, jamais le temps.
  const [calibPhase, setCalibPhase] = useState('checking');
  const [calibRoundIndex, setCalibRoundIndex] = useState(0);
  const calibCurrentRungRef = useRef(1);
  const calibStepPhaseRef = useRef('montee');
  const calibRoundsMonteeRef = useRef(0);
  const calibRoundsDescenteRef = useRef(0);
  const calibErrorsRef = useRef(0);
  const CALIB_SAUTS_MONTEE = [2, 4, 6, 6];

  const loadActivity = useCallback(async (jeuId, currentRung) => {
    setLoading(true);
    const { niveau, palier } = gradeAndPalierFromRung(currentRung);
    const { data } = await supabase
      .from('contenu_mini_jeu')
      .select('id, donnees')
      .eq('mini_jeu_id', jeuId)
      .eq('niveau', niveau)
      .eq('palier', palier)
      .eq('actif', true)
      .limit(10);

    const pick = (data ?? [])[Math.floor(Math.random() * (data?.length ?? 1))];
    if (pick) {
      setCategories(pick.donnees.categories);
      setPool(shuffle(pick.donnees.items.map((it, i) => ({ ...it, key: i }))));
      setTotalItems(pick.donnees.items.length);
      setPlacedCount(0);
      speakSmart('Range chaque objet dans la bonne case !');
    }
    setLoading(false);
  }, []);

  function terminerCalibrage(jeuId, finalRung) {
    (async () => {
      try {
        await supabase.from('progression').upsert(
          {
            profil_id: profil.id,
            mini_jeu_id: jeuId,
            palier_actuel: finalRung,
            details: { streak: 0 },
            temps_reference_secondes: null,
            echecs_consecutifs: 0,
          },
          { onConflict: 'profil_id,mini_jeu_id' }
        );
      } catch (e) {
        // Non bloquant.
      }
    })();
    setRung(finalRung);
    errorsTotal.current = 0;
    setCalibPhase('play');
    loadActivity(jeuId, finalRung);
  }

  function handleCalibrationResult(jeuId, isCorrect) {
    setCalibRoundIndex((i) => i + 1);
    calibErrorsRef.current = 0;
    if (calibStepPhaseRef.current === 'montee') {
      calibRoundsMonteeRef.current += 1;
      if (!isCorrect) {
        calibStepPhaseRef.current = 'descente';
        calibCurrentRungRef.current = Math.max(1, calibCurrentRungRef.current - 2);
        loadActivity(jeuId, calibCurrentRungRef.current);
        return;
      }
      if (calibRoundsMonteeRef.current >= 4) {
        terminerCalibrage(jeuId, Math.min(gameMaxRung, calibCurrentRungRef.current));
        return;
      }
      const saut = CALIB_SAUTS_MONTEE[calibRoundsMonteeRef.current] ?? 6;
      calibCurrentRungRef.current = Math.min(gameMaxRung, calibCurrentRungRef.current + saut);
      loadActivity(jeuId, calibCurrentRungRef.current);
      return;
    }

    calibRoundsDescenteRef.current += 1;
    if (isCorrect) {
      terminerCalibrage(jeuId, Math.min(gameMaxRung, calibCurrentRungRef.current));
      return;
    }
    if (calibRoundsDescenteRef.current >= 3) {
      terminerCalibrage(jeuId, Math.min(gameMaxRung, calibCurrentRungRef.current));
      return;
    }
    calibCurrentRungRef.current = Math.max(1, calibCurrentRungRef.current - 2);
    loadActivity(jeuId, calibCurrentRungRef.current);
  }

  useEffect(() => {
    (async () => {
      const { data: jeu } = await supabase
        .from('mini_jeux')
        .select('id')
        .eq('code', 'tri_village')
        .single();
      if (!jeu) return;
      setMiniJeuId(jeu.id);

      const { data: prog } = await supabase
        .from('progression')
        .select('palier_actuel')
        .eq('profil_id', profil.id)
        .eq('mini_jeu_id', jeu.id)
        .maybeSingle();

      if (!prog) {
        const base = Math.min(gameMaxRung, rungFromGradeAndPalier(profil.niveau_defaut, 1));
        calibCurrentRungRef.current = base;
        calibStepPhaseRef.current = 'montee';
        calibRoundsMonteeRef.current = 0;
        calibRoundsDescenteRef.current = 0;
        calibErrorsRef.current = 0;
        setCalibRoundIndex(0);
        setCalibPhase('calibrating');
        loadActivity(jeu.id, base);
        return;
      }

      const startRung = Math.min(prog.palier_actuel, gameMaxRung);
      setRung(startRung);
      setCalibPhase('play');
      loadActivity(jeu.id, startRung);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profil.id]);

  async function finishSession() {
    if (!miniJeuId) return;
    const durationSeconds = Math.round((Date.now() - startedAt.current) / 1000);
    const tempsMoyenParManche = Math.round(durationSeconds / totalItems);
    const precomputedRung = await computeStreakRung({
      profil, miniJeuId, currentRung: rung, wasPerfect: errorsTotal.current <= 1, maxRung: gameMaxRung,
      erreursTotal: errorsTotal.current, totalRounds: totalItems, dureeMoyenneManche: tempsMoyenParManche,
    });
    const summary = await completeSession({
      profil, miniJeuId, currentRung: rung,
      erreursTotal: errorsTotal.current,
      dureeSecondes: durationSeconds,
      totalRounds: totalItems,
      startedAt: startedAt.current,
      tempsMoyenParManche,
      maxRung: gameMaxRung,
      precomputedRung,
    });
    nextRungRef.current = precomputedRung.newRung;
    setSessionSummary(summary);
    setSessionDone(true);
  }

  function proceedToNextActivity() {
    const newRung = nextRungRef.current ?? rung;
    setSessionDone(false);
    errorsTotal.current = 0;
    startedAt.current = Date.now();
    setRung(newRung);
    loadActivity(miniJeuId, newRung);
  }

  function onItemPress(index) {
    setSelected(index === selected ? null : index);
  }

  function onCategoryPress(cat) {
    if (selected === null) return;
    const item = pool[selected];
    if (item.cat === cat) {
      maybePlayMemo(memosConfig.current, 'bonne_reponse');
      const nextPool = pool.filter((_, i) => i !== selected);
      setPool(nextPool);
      setPlacedCount((c) => c + 1);
      setSelected(null);
      if (nextPool.length === 0) {
        if (calibPhase === 'calibrating') {
          const isCorrect = calibErrorsRef.current === 0;
          speakSmart(isCorrect ? 'Bravo, tout est bien rangé !' : "Bien joué, on continue !");
          setTimeout(() => handleCalibrationResult(miniJeuId, isCorrect), 500);
        } else {
          setTimeout(finishSession, 400);
        }
      }
    } else if (calibPhase === 'calibrating') {
      calibErrorsRef.current += 1;
      setSelected(null);
    } else {
      errorsTotal.current += 1;
      maybePlayMemo(memosConfig.current, 'mauvaise_reponse');
      setSelected(null);
    }
  }

  if (sessionDone) {
    return (
      <SessionEndScreen
        profil={profil}
        summary={sessionSummary}
        navigation={navigation}
        onContinue={proceedToNextActivity}
      />
    );
  }

  if (loading || categories.length === 0) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.mossDeep} />
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={[styles.gameScreenScroll, { backgroundColor: themeBgForGame('tri_village') }]}>
      <View style={styles.topBar}>
        <Pressable onPress={() => navigation.goBack()}>
          <Text style={styles.back}>‹</Text>
        </Pressable>
        {calibPhase === 'calibrating' ? <TestNiveauPill /> : (
          <Text style={styles.gameTitle}>🗂️ Le Tri du Village</Text>
        )}
        {calibPhase === 'play' && (
          <Pressable
            onPress={() => {
              Alert.alert(
                'Refaire le calibrage ?',
                "On va reposer quelques questions pour retrouver le bon niveau. C'est rapide !",
                [
                  { text: 'Annuler', style: 'cancel' },
                  {
                    text: 'Oui, on y va !',
                    onPress: () => {
                      const base = Math.min(gameMaxRung, rungFromGradeAndPalier(profil.niveau_defaut, 1));
                      calibCurrentRungRef.current = base;
                      calibStepPhaseRef.current = 'montee';
                      calibRoundsMonteeRef.current = 0;
                      calibRoundsDescenteRef.current = 0;
                      calibErrorsRef.current = 0;
                      setCalibRoundIndex(0);
                      setCalibPhase('calibrating');
                      loadActivity(miniJeuId, base);
                    },
                  },
                ]
              );
            }}
            hitSlop={10}
          >
            <Text style={{ fontSize: 20 }}>🔄</Text>
          </Pressable>
        )}
        <Text style={styles.roundLabel}>
          {calibPhase === 'calibrating' ? `Manche ${calibRoundIndex + 1}` : `${placedCount}/${totalItems}`}
        </Text>
      </View>

      <NiveauBadge rung={rung} />
      {toastNiveau != null && <NiveauSuperieurToast rung={toastNiveau} />}

      <View style={styles.gameCharacter}>
        <BouncingWrap><Noisette size={44} /></BouncingWrap>
      </View>

      <View style={styles.promptZone}>
        <Text style={styles.promptText}>
          {selected === null ? 'Touche un objet, puis sa bonne case !' : 'Maintenant, touche la bonne case !'}
        </Text>
        <Pressable
          style={styles.listenButton}
          onPress={() => speakSmart(selected === null ? 'Touche un objet, puis sa bonne case !' : 'Maintenant, touche la bonne case !')}
        >
          <Text style={styles.listenText}>🎤 Écouter</Text>
        </Pressable>
      </View>

      <View style={styles.triPool}>
        {pool.map((item, i) => {
          const longueur = String(item.val).length;
          // Un emoji/mot court garde une grande police ; une phrase entiere
          // (contenu sciences/logique) reduit la police et s'etale sur
          // plusieurs lignes plutot que d'etre coupee - retour de
          // Thierry, le texte etait illisible, tronque sur une seule
          // ligne dans une case beaucoup trop petite.
          const fontSize = longueur <= 4 ? 26 : Math.max(13, 22 - Math.max(0, longueur - 6) * 0.35);
          return (
            <Pressable
              key={item.key}
              style={[styles.triItem, selected === i && styles.triItemSelected]}
              onPress={() => onItemPress(i)}
            >
              <Text style={[styles.triItemText, { fontSize }]} numberOfLines={4}>
                {item.val}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.triCategories}>
        {categories.map((cat) => (
          <Pressable key={cat} style={styles.triCategoryBox} onPress={() => onCategoryPress(cat)}>
            <Text style={styles.triCategoryText}>{cat}</Text>
            <Pressable
              style={styles.triCategoryListenBtn}
              onPress={() => speakSmart(cat)}
              hitSlop={8}
            >
              <Text style={{ fontSize: 12 }}>🎤</Text>
            </Pressable>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

// ============================================================
// Le Puzzle du Moulin — logique : toucher les pieces numerotees
// dans l'ordre croissant pour reconstituer l'image. Mecanique
// differente : ordre a respecter sur une grille.
// ============================================================
function targetPiecesForPalier(palier) {
  if (palier === 1) return 6;
  if (palier === 2) return 9;
  return 12;
}

const PUZZLE_REWARDS = ['🦋', '🌈', '🎨', '🚀', '🏰', '🌻', '🦄', '🐉', '⛵', '🎪'];

// Sequences ordonnees pour le mode "associations" du Puzzle du Moulin :
// toucher les etapes dans le bon ordre logique/chronologique, plutot que
// des nombres. Melange de courtes (3-4 etapes) et longues (6-9 etapes) -
// les longues ne sont proposees qu'a partir du CE2 (voir puzzleModesDisponibles).
const PUZZLE_ASSOCIATIONS = [
  ['Œuf', 'Poussin', 'Poule'],
  ['Œuf', 'Têtard', 'Grenouille'],
  ['Chenille', 'Cocon', 'Papillon'],
  ['Graine', 'Pousse', 'Fleur'],
  ['Matin', 'Midi', 'Soir'],
  ['Printemps', 'Été', 'Automne', 'Hiver'],
  ['Bébé', 'Enfant', 'Adolescent', 'Adulte'],
  ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'],
  ['Réveil', 'Petit-déjeuner', 'École', 'Déjeuner', 'Après-midi', 'Goûter', 'Dîner', 'Coucher'],
  ['Graine', 'Racine', 'Tige', 'Feuilles', 'Fleur', 'Fruit'],
  ['Œuf', 'Chenille', 'Chrysalide', 'Papillon'],
  ['Bébé', 'Enfant', 'Adolescent', 'Adulte', 'Personne âgée'],
];

// Quels modes sont debloques a un rang donne - retour de Thierry : le
// puzzle doit s'enrichir avec le niveau (comptage a sauts, suites,
// calculs de plus en plus avances, associations logiques), pas rester
// un simple comptage de 1 en 1 du debut a la fin.
function puzzleModesDisponibles(rung) {
  const modes = ['compte_1'];
  if (rung >= rungFromGradeAndPalier('cp', 1)) modes.push('compte_sauts', 'associations');
  if (rung >= rungFromGradeAndPalier('ce1', 1)) modes.push('suites_additives', 'calcul_addition');
  if (rung >= rungFromGradeAndPalier('ce2', 1)) modes.push('calcul_soustraction');
  if (rung >= rungFromGradeAndPalier('cm1', 1)) modes.push('calcul_multiplication');
  if (rung >= rungFromGradeAndPalier('cm2', 1)) modes.push('calcul_division');
  if (rung >= rungFromGradeAndPalier('6e', 1)) modes.push('calcul_avance');
  return modes;
}

// ============================================================
// Le Labyrinthe de la Grotte (zone "logique") - etape 2 : vrai labyrinthe
// avec embranchements et impasses (algorithme classique "recursive
// backtracker" - genere un labyrinthe parfait : toutes les cases sont
// reliees, un seul vrai chemin le plus court entre deux cases, mais de
// vraies impasses a explorer, comme un labyrinthe papier).
//
// Deplacement au doigt par glisser : l'enfant fait glisser son doigt de
// case en case, aucune ambiguite possible car le moteur regarde juste
// quelle case se trouve sous le doigt a chaque instant (comme un jeu de
// mots ou l'on relie des lettres adjacentes). Aucune penalite pour les
// impasses : exploration totalement libre, seul le fait d'atteindre le
// tresor compte.
//
// La grille est generique : elle remplit tout l'ecran disponible avec une
// taille de case fixe et fiable au toucher (memes dimensions pour tous
// les enfants). Ce qui varie avec le niveau, c'est la DISTANCE entre le
// depart et le tresor (donc la complexite du trajet a trouver), pas la
// taille de la grille.
// ============================================================
const MAZE_CELL_SIZE = 34; // taille fixe, fiable au doigt

function mazeGridDimensionsForScreen(screenWidth, screenHeight, cellSize = MAZE_CELL_SIZE) {
  const usableWidth = screenWidth - 24;
  const usableHeight = screenHeight - 90; // petit titre compact + marges seulement (plus de mascotte)
  const cols = Math.max(5, Math.floor(usableWidth / (cellSize + 2)));
  const rows = Math.max(6, Math.floor(usableHeight / (cellSize + 2)));
  return { rows, cols };
}

// Genere un labyrinthe parfait par parcours en profondeur avec retour en
// arriere : chaque case commence entouree de 4 murs, on retire les murs au
// fur et a mesure qu'on visite des cases voisines non visitees.
function generateMazeWalls(rows, cols, rung = 1, maxRung = 21, tressageMax = 0.22) {
  const cells = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => ({ top: true, right: true, bottom: true, left: true }))
  );
  const visited = Array.from({ length: rows }, () => Array(cols).fill(false));

  function neighborsOf(r, c) {
    const list = [];
    if (r > 0) list.push([r - 1, c, 'top', 'bottom']);
    if (r < rows - 1) list.push([r + 1, c, 'bottom', 'top']);
    if (c > 0) list.push([r, c - 1, 'left', 'right']);
    if (c < cols - 1) list.push([r, c + 1, 'right', 'left']);
    return list;
  }

  const startR = 0, startC = 0;
  visited[startR][startC] = true;

  // Algorithme de Prim aleatoire plutot qu'un simple parcours en profondeur
  // : produit naturellement beaucoup plus d'embranchements et d'impasses
  // courtes des le debut, au lieu de longs couloirs qui serpentent sans
  // jamais vraiment bifurquer.
  let frontier = neighborsOf(startR, startC).map(([nr, nc, wallHere, wallThere]) => [startR, startC, wallHere, wallThere, nr, nc]);

  while (frontier.length > 0) {
    const idx = Math.floor(Math.random() * frontier.length);
    const [r, c, wallHere, wallThere, nr, nc] = frontier[idx];
    frontier.splice(idx, 1);
    if (visited[nr][nc]) continue;
    cells[r][c][wallHere] = false;
    cells[nr][nc][wallThere] = false;
    visited[nr][nc] = true;
    for (const [nnr, nnc, wallHere2, wallThere2] of neighborsOf(nr, nc)) {
      if (!visited[nnr][nnc]) {
        frontier.push([nr, nc, wallHere2, wallThere2, nnr, nnc]);
      }
    }
  }

  // Tressage : on retire un peu plus de murs au hasard pour creer de
  // vraies boucles (plusieurs chemins possibles, des croisements) - mais
  // seulement pour les petits niveaux, ou un labyrinthe plus ouvert et
  // indulgent convient mieux. Plus le niveau grandit, plus le tressage
  // diminue, jusqu'a un labyrinthe completement ferme (aucun espace libre,
  // uniquement des couloirs muraille a muraille) au niveau maximum.
  const ratioNiveau = Math.max(0, Math.min(1, (rung - 1) / Math.max(1, maxRung - 1)));
  const tauxTressage = tressageMax * (1 - ratioNiveau); // 22% au debut -> 0% au maximum
  const murs = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (c < cols - 1 && cells[r][c].right) murs.push([r, c, 'right', r, c + 1, 'left']);
      if (r < rows - 1 && cells[r][c].bottom) murs.push([r, c, 'bottom', r + 1, c, 'top']);
    }
  }
  const muresATresser = shuffle(murs).slice(0, Math.round(murs.length * tauxTressage));
  for (const [r, c, wallHere, nr, nc, wallThere] of muresATresser) {
    cells[r][c][wallHere] = false;
    cells[nr][nc][wallThere] = false;
  }

  // S'assure que le depart a toujours au moins 2 directions ouvertes : un
  // vrai choix des la premiere case, jamais un simple couloir impose.
  const ouvertesDepart = ['top', 'right', 'bottom', 'left'].filter((k) => !cells[startR][startC][k]);
  if (ouvertesDepart.length < 2) {
    const candidats = neighborsOf(startR, startC).filter(([, , wallHere]) => cells[startR][startC][wallHere]);
    if (candidats.length > 0) {
      const [nr, nc, wallHere, wallThere] = candidats[Math.floor(Math.random() * candidats.length)];
      cells[startR][startC][wallHere] = false;
      cells[nr][nc][wallThere] = false;
    }
  }

  return cells;
}

// Distances depuis le depart vers toutes les cases (parcours en largeur),
// pour choisir un tresor a la bonne distance selon le niveau de l'enfant.
function bfsDistances(cells, rows, cols, startR, startC) {
  const dist = Array.from({ length: rows }, () => Array(cols).fill(-1));
  dist[startR][startC] = 0;
  const queue = [[startR, startC]];
  let head = 0;
  while (head < queue.length) {
    const [r, c] = queue[head++];
    const cell = cells[r][c];
    const moves = [];
    if (!cell.top) moves.push([r - 1, c]);
    if (!cell.bottom) moves.push([r + 1, c]);
    if (!cell.left) moves.push([r, c - 1]);
    if (!cell.right) moves.push([r, c + 1]);
    for (const [nr, nc] of moves) {
      if (dist[nr][nc] === -1) {
        dist[nr][nc] = dist[r][c] + 1;
        queue.push([nr, nc]);
      }
    }
  }
  return dist;
}

function pickTreasureForRung(dist, rows, cols, rung, maxRung, minRatio = 0.2) {
  let maxDist = 0;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (dist[r][c] > maxDist) maxDist = dist[r][c];
  const ratio = Math.max(minRatio, Math.min(1, rung / Math.max(1, maxRung)));
  const target = Math.max(1, Math.round(maxDist * ratio)); // jamais 0 : le tresor ne doit jamais tomber sur la case de depart (theorique vu la taille min du labyrinthe, mais gratuit a proteger)
  let best = { r: 0, c: 0, diff: Infinity };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const diff = Math.abs(dist[r][c] - target);
      if (diff < best.diff) best = { r, c, diff };
    }
  }
  return { r: best.r, c: best.c, targetDist: target };
}

function canMove(cells, r, c, dr, dc) {
  const cell = cells[r]?.[c];
  if (!cell) return false;
  if (dr === -1 && cell.top) return false;
  if (dr === 1 && cell.bottom) return false;
  if (dc === -1 && cell.left) return false;
  if (dc === 1 && cell.right) return false;
  return true;
}

// Retrace le plus court chemin du depart au tresor (via le tableau des
// distances BFS deja calcule), pour savoir ou poser les pieges de facon a
// ce qu'ils soient forcement rencontres en suivant la route la plus directe.
function bfsPath(cells, dist, startR, startC, endR, endC) {
  const path = [{ r: endR, c: endC }];
  let r = endR, c = endC;
  while (r !== startR || c !== startC) {
    const cell = cells[r][c];
    const options = [];
    if (!cell.top && dist[r - 1]?.[c] === dist[r][c] - 1) options.push([r - 1, c]);
    if (!cell.bottom && dist[r + 1]?.[c] === dist[r][c] - 1) options.push([r + 1, c]);
    if (!cell.left && dist[r]?.[c - 1] === dist[r][c] - 1) options.push([r, c - 1]);
    if (!cell.right && dist[r]?.[c + 1] === dist[r][c] - 1) options.push([r, c + 1]);
    if (options.length === 0) break; // securite, ne devrait pas arriver
    [r, c] = options[0];
    path.push({ r, c });
  }
  return path.reverse();
}

// Choisit quelques cases-piege reparties le long du chemin le plus direct
// (jamais la toute premiere ni la toute derniere case), pour qu'un enfant
// qui suit la route la plus evidente les rencontre forcement. Le nombre de
// pieges augmente doucement avec le niveau.
function pickTrapCells(path, rung, plus = 1, maxN = 4) {
  if (path.length <= 3) return [];
  const nbPieges = Math.min(maxN, Math.max(1, Math.floor(rung / 3) + plus));
  const interieur = path.slice(1, -1);
  if (interieur.length === 0) return [];
  const pas = interieur.length / (nbPieges + 1);
  const pieges = [];
  for (let i = 1; i <= nbPieges; i++) {
    const idx = Math.min(interieur.length - 1, Math.round(pas * i));
    pieges.push(interieur[idx]);
  }
  return pieges;
}

function MazeGridVisual({ cells, rows, cols, pos, start, treasure, visitedSet, trapCells, trapsResolus, onTouchStart, onTouchMove, gridRef, cellSize: cellSizeProp, showTraps, monsters, onLockScroll }) {
  const cellSize = cellSizeProp ?? MAZE_CELL_SIZE;
  const monsterAt = new Map((monsters ?? []).map((m) => [`${m.r},${m.c}`, m.emoji]));
  const wallColor = '#3D2E4F';

  return (
    <View
      ref={gridRef}
      collapsable={false}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={(e) => { onLockScroll && onLockScroll(true); onTouchStart(e.nativeEvent.pageX, e.nativeEvent.pageY); }}
      onResponderMove={(e) => onTouchMove(e.nativeEvent.pageX, e.nativeEvent.pageY)}
      onResponderRelease={() => onLockScroll && onLockScroll(false)}
      onResponderTerminate={() => onLockScroll && onLockScroll(false)}
      onResponderTerminationRequest={() => false}
      style={{ alignSelf: 'center', marginVertical: 12, backgroundColor: '#EDE7F6', borderRadius: 6 }}
    >
      {cells.map((row, r) => (
        <View key={r} style={{ flexDirection: 'row' }}>
          {row.map((cell, c) => {
            const isVisited = visitedSet.has(`${r},${c}`);
            const isPos = pos.r === r && pos.c === c;
            const isStart = start.r === r && start.c === c;
            const isTreasure = treasure.r === r && treasure.c === c;
            const isTrapResolu = trapsResolus?.has(`${r},${c}`);
            const isTrapActif = !!showTraps && !isTrapResolu && (trapCells ?? []).some((t) => t.r === r && t.c === c);
            const monstre = monsterAt.get(`${r},${c}`);
            return (
              <View
                key={c}
                style={{
                  width: cellSize,
                  height: cellSize,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: isVisited ? '#C9B8E8' : '#FBF8FF',
                  borderTopWidth: cell.top ? 2 : 0,
                  borderBottomWidth: cell.bottom ? 2 : 0,
                  borderLeftWidth: cell.left ? 2 : 0,
                  borderRightWidth: cell.right ? 2 : 0,
                  borderColor: wallColor,
                }}
              >
                {isPos && <Text style={{ fontSize: cellSize * 0.6 }}>🧑</Text>}
                {!isPos && monstre && <Text style={{ fontSize: cellSize * 0.65 }}>{monstre}</Text>}
                {!isPos && !monstre && isTreasure && <Text style={{ fontSize: cellSize * 0.6 }}>💎</Text>}
                {!isPos && !monstre && !isTreasure && isTrapActif && <Text style={{ fontSize: cellSize * 0.5 }}>❓</Text>}
                {!isPos && !monstre && !isTreasure && isTrapResolu && <Text style={{ fontSize: cellSize * 0.5 }}>⭐</Text>}
                {!isPos && !monstre && !isTreasure && !isTrapActif && !isTrapResolu && isStart && isVisited && (
                  <View style={{ width: cellSize * 0.25, height: cellSize * 0.25, borderRadius: 99, backgroundColor: '#9B7FC4' }} />
                )}
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}

// Va chercher une question-piege adaptee au vrai niveau de l'enfant dans un
// AUTRE jeu (logique ou calcul) plutot que de creer du contenu specifique
// au labyrinthe - reutilise Le Jeu des Intrus (logique, correspond au theme
// de la zone) et La Balance de la Prairie (calcul), en alternance.
async function fetchTrapQuestion(profil) {
  const source = Math.random() < 0.6 ? 'jeu_intrus' : 'balance_prairie';
  try {
    const { data: jeu } = await supabase.from('mini_jeux').select('id').eq('code', source).single();
    if (!jeu) return null;
    const { data: prog } = await supabase
      .from('progression')
      .select('palier_actuel')
      .eq('profil_id', profil.id)
      .eq('mini_jeu_id', jeu.id)
      .maybeSingle();
    const rung = prog?.palier_actuel ?? rungFromGradeAndPalier(profil.niveau_defaut, 1);
    const { niveau, palier } = gradeAndPalierFromRung(rung);
    const { data: contenu } = await supabase
      .from('contenu_mini_jeu')
      .select('donnees')
      .eq('mini_jeu_id', jeu.id)
      .eq('niveau', niveau)
      .eq('palier', palier)
      .eq('actif', true);
    if (!contenu || contenu.length === 0) return null;
    const pick = contenu[Math.floor(Math.random() * contenu.length)].donnees;

    if (source === 'jeu_intrus' && pick.items && pick.intrus) {
      return {
        question: "Trouve l'intrus !",
        options: shuffle(pick.items),
        bonneReponse: pick.intrus,
      };
    }
    if (source === 'balance_prairie' && pick.options && pick.manque != null) {
      return {
        question: `La balance a ${pick.gauche} d'un côté. De l'autre, il y a déjà ${pick.droit_connu}. Combien manque-t-il ?`,
        options: shuffle(pick.options),
        bonneReponse: pick.manque,
      };
    }
    return null;
  } catch (e) {
    return null;
  }
}

function TrapQuestionModal({ visible, trapData, onAnswer }) {
  useEffect(() => {
    if (!visible || !trapData) return;
    let cancelled = false;
    (async () => {
      await speakSmart(trapData.question);
      for (const opt of trapData.options) {
        if (cancelled) return;
        await speakSmart(String(opt));
      }
    })();
    return () => { cancelled = true; Speech.stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, trapData]);

  if (!trapData) return null;
  return (
    <Modal visible={visible} animationType="fade" transparent>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
            <Text style={styles.modalTitle}>🔒 Piège !</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 16 }}>
            <Text style={{ flex: 1, textAlign: 'center', fontSize: 16, color: colors.ink }}>
              {trapData.question}
            </Text>
            <Pressable onPress={() => speakSmart(trapData.question)} hitSlop={8}>
              <Text style={{ fontSize: 18 }}>🎤</Text>
            </Pressable>
          </View>
          <View style={{ gap: 10 }}>
            {trapData.options.map((opt, i) => (
              <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Pressable
                  style={[styles.button, { flex: 1, marginTop: 0 }]}
                  onPress={() => onAnswer(reponsesEquivalentes(opt, trapData.bonneReponse))}
                >
                  <Text style={styles.buttonText}>{String(opt)}</Text>
                </Pressable>
                <Pressable onPress={() => speakSmart(String(opt))} hitSlop={8}>
                  <Text style={{ fontSize: 16 }}>🎤</Text>
                </Pressable>
              </View>
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
}

function LabyrintheGrotteScreen({ route, navigation }) {
  const [scrollLocked, setScrollLocked] = useState(false);
  const memosConfig = useRef(null);
  useEffect(() => { fetchMemosConfig(route.params.profil.famille_id).then((cfg) => { memosConfig.current = cfg; }); }, []);
  useEffect(() => { stopBgMusic(); }, []); // pas de musique pendant les jeux, pour la concentration

  const { profil } = route.params;
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const gameMaxRung = rungFromGradeAndPalier('6e', 3); // retour de Thierry : plafond releve, cm2 etait atteint trop vite par certains enfants
  const { rows, cols } = useMemo(
    () => mazeGridDimensionsForScreen(screenWidth, screenHeight - 85),
    [screenWidth, screenHeight]
  );
  const [miniJeuId, setMiniJeuId] = useState(null);
  const [rung, setRung] = useState(() => rungFromGradeAndPalier(profil.niveau_defaut, 1));
  const toastNiveau = useNiveauSuperieurDetector(rung, miniJeuId, profil.id);
  const [cells, setCells] = useState(null);
  const [pos, setPos] = useState({ r: 0, c: 0 });
  const [treasure, setTreasure] = useState({ r: 0, c: 0 });
  const [visitedSet, setVisitedSet] = useState(() => new Set());
  const [trapsResolus, setTrapsResolus] = useState(() => new Set());
  const [activeTrap, setActiveTrap] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionDone, setSessionDone] = useState(false);
  const [sessionSummary, setSessionSummary] = useState(null);
  const startedAt = useRef(Date.now());
  const cellsRef = useRef(null);
  const posRef = useRef({ r: 0, c: 0 });
  const treasureRef = useRef({ r: 0, c: 0 });
  const finishedRef = useRef(false);
  const stepsCountRef = useRef(0);
  const targetDistRef = useRef(0);
  const trapCellsRef = useRef([]);
  const trapsResolusRef = useRef(new Set());
  const trapActiveRef = useRef(false); // bloque les deplacements pendant qu'une question est affichee
  const piegesRatesRef = useRef(0); // pieges rates durant la manche en cours (signal d'erreur pour le calibrage)

  // Calibrage adaptatif : ici, une "manche" de calibrage est un labyrinthe
  // COMPLET (trouver le tresor), donc on reduit le nombre de manches (3
  // montee max, 2 descente max). Le signal d'erreur est le nombre de
  // pieges rates (pas d'autre notion d'erreur dans ce jeu, volontairement
  // simple en temps normal). Seules les erreurs comptent, jamais le temps.
  const [calibPhase, setCalibPhase] = useState('checking');
  const [calibRoundIndex, setCalibRoundIndex] = useState(0);
  const calibCurrentRungRef = useRef(1);
  const calibStepPhaseRef = useRef('montee');
  const calibRoundsMonteeRef = useRef(0);
  const calibRoundsDescenteRef = useRef(0);
  const CALIB_SAUTS_MONTEE = [3, 6, 6];

  const loadMaze = useCallback((currentRung) => {
    setLoading(true);
    const generated = generateMazeWalls(rows, cols, currentRung, gameMaxRung);
    const dist = bfsDistances(generated, rows, cols, 0, 0);
    const t = pickTreasureForRung(dist, rows, cols, currentRung, gameMaxRung);
    const chemin = bfsPath(generated, dist, 0, 0, t.r, t.c);
    const pieges = pickTrapCells(chemin, currentRung);
    cellsRef.current = generated;
    posRef.current = { r: 0, c: 0 };
    treasureRef.current = { r: t.r, c: t.c };
    targetDistRef.current = t.targetDist;
    trapCellsRef.current = pieges;
    trapsResolusRef.current = new Set();
    finishedRef.current = false;
    stepsCountRef.current = 0;
    piegesRatesRef.current = 0;
    setCells(generated);
    setPos({ r: 0, c: 0 });
    setTreasure({ r: t.r, c: t.c });
    setVisitedSet(new Set(['0,0']));
    setTrapsResolus(new Set());
    setActiveTrap(null);
    trapActiveRef.current = false;
    speakSmart('Fais glisser ton doigt pour trouver le chemin jusqu\u2019au trésor ! Attention aux pièges.');
    setLoading(false);
  }, [rows, cols, gameMaxRung]);

  useEffect(() => {
    (async () => {
      const { data: jeu } = await supabase.from('mini_jeux').select('id').eq('code', 'labyrinthe_grotte').single();
      if (!jeu) return;
      setMiniJeuId(jeu.id);

      const { data: prog } = await supabase
        .from('progression')
        .select('palier_actuel')
        .eq('profil_id', profil.id)
        .eq('mini_jeu_id', jeu.id)
        .maybeSingle();

      if (!prog) {
        const base = Math.min(gameMaxRung, rungFromGradeAndPalier(profil.niveau_defaut, 1));
        calibCurrentRungRef.current = base;
        calibStepPhaseRef.current = 'montee';
        calibRoundsMonteeRef.current = 0;
        calibRoundsDescenteRef.current = 0;
        setCalibRoundIndex(0);
        setCalibPhase('calibrating');
        loadMaze(base);
        return;
      }

      const startRung = Math.min(prog.palier_actuel, gameMaxRung);
      setRung(startRung);
      setCalibPhase('play');
      loadMaze(startRung);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profil.id, rows, cols]);

  function terminerCalibrage(finalRung) {
    (async () => {
      try {
        await supabase.from('progression').upsert(
          {
            profil_id: profil.id,
            mini_jeu_id: miniJeuId,
            palier_actuel: finalRung,
            details: { streak: 0 },
            temps_reference_secondes: null,
            echecs_consecutifs: 0,
          },
          { onConflict: 'profil_id,mini_jeu_id' }
        );
      } catch (e) {
        // Non bloquant.
      }
    })();
    setRung(finalRung);
    setCalibPhase('play');
    loadMaze(finalRung);
  }

  function handleCalibrationResult(isCorrect) {
    setCalibRoundIndex((i) => i + 1);
    if (calibStepPhaseRef.current === 'montee') {
      calibRoundsMonteeRef.current += 1;
      if (!isCorrect) {
        calibStepPhaseRef.current = 'descente';
        calibCurrentRungRef.current = Math.max(1, calibCurrentRungRef.current - 3);
        loadMaze(calibCurrentRungRef.current);
        return;
      }
      if (calibRoundsMonteeRef.current >= 3) {
        terminerCalibrage(Math.min(gameMaxRung, calibCurrentRungRef.current));
        return;
      }
      const saut = CALIB_SAUTS_MONTEE[calibRoundsMonteeRef.current] ?? 6;
      calibCurrentRungRef.current = Math.min(gameMaxRung, calibCurrentRungRef.current + saut);
      loadMaze(calibCurrentRungRef.current);
      return;
    }

    calibRoundsDescenteRef.current += 1;
    if (isCorrect) {
      terminerCalibrage(Math.min(gameMaxRung, calibCurrentRungRef.current));
      return;
    }
    if (calibRoundsDescenteRef.current >= 2) {
      terminerCalibrage(Math.min(gameMaxRung, calibCurrentRungRef.current));
      return;
    }
    calibCurrentRungRef.current = Math.max(1, calibCurrentRungRef.current - 3);
    loadMaze(calibCurrentRungRef.current);
  }

  async function finishSession() {
    if (!miniJeuId || finishedRef.current) return;
    finishedRef.current = true;
    const durationSeconds = Math.round((Date.now() - startedAt.current) / 1000);
    // Progression rapide et volontairement simple : chaque labyrinthe
    // resolu fait monter d'un cran (le vrai defi vient desormais de la
    // richesse du labyrinthe lui-meme - embranchements, boucles - pas
    // d'un systeme de "2 reussites d'affilee" comme les autres jeux.
    const newRung = Math.min(gameMaxRung, rung + 1);
    const precomputedRung = {
      newRung,
      direction: newRung > rung ? 'up' : 'same',
      raison: newRung > rung ? 'parfait_rapide' : 'encore_un_effort',
    };
    const summary = await completeSession({
      profil, miniJeuId, currentRung: rung,
      erreursTotal: 0,
      dureeSecondes: durationSeconds,
      totalRounds: Math.max(1, targetDistRef.current),
      startedAt: startedAt.current,
      maxRung: gameMaxRung,
      precomputedRung,
    });
    setSessionSummary(summary);
    setSessionDone(true);
  }

  function proceedToNextActivity() {
    const newRung = sessionSummary?.newRung ?? rung;
    setSessionDone(false);
    startedAt.current = Date.now();
    setRung(newRung);
    loadMaze(newRung);
  }

  function tryMoveTo(r, c) {
    if (finishedRef.current || !cellsRef.current || trapActiveRef.current) return;
    if (r < 0 || r >= rows || c < 0 || c >= cols) return;
    const { r: pr, c: pc } = posRef.current;
    if (r === pr && c === pc) return; // deja ici
    const dr = r - pr, dc = c - pc;
    // Seuls les deplacements vers une case immediatement adjacente comptent.
    if (Math.abs(dr) + Math.abs(dc) !== 1) return;
    if (!canMove(cellsRef.current, pr, pc, dr, dc)) return; // un mur bloque

    posRef.current = { r, c };
    stepsCountRef.current += 1;
    setPos({ r, c });
    setVisitedSet((prev) => {
      const next = new Set(prev);
      next.add(`${r},${c}`);
      return next;
    });

    if (r === treasureRef.current.r && c === treasureRef.current.c) {
      speakSmart('Bravo, tu as trouvé le trésor !');
      if (calibPhase === 'calibrating') {
        const isCorrect = piegesRatesRef.current === 0;
        setTimeout(() => handleCalibrationResult(isCorrect), 500);
      } else {
        setTimeout(finishSession, 500);
      }
      return;
    }

    // Case-piege non encore resolue : on bloque le deplacement et on pose
    // une question adaptee au vrai niveau de l'enfant dans un autre jeu.
    const surUnPiege = trapCellsRef.current.some((p) => p.r === r && p.c === c);
    const dejaResolu = trapsResolusRef.current.has(`${r},${c}`);
    if (surUnPiege && !dejaResolu) {
      trapActiveRef.current = true;
      (async () => {
        const question = await fetchTrapQuestion(profil);
        if (question) {
          setActiveTrap({ ...question, cellKey: `${r},${c}` });
        } else {
          trapActiveRef.current = false; // pas de contenu dispo, on ne bloque pas l'enfant pour rien
        }
      })();
    }
  }

  function handleTrapAnswer(correct) {
    if (!activeTrap) return;
    if (correct) {
      maybePlayMemo(memosConfig.current, 'bonne_reponse');
      speakSmart('Bravo, bonne réponse !');
      trapsResolusRef.current.add(activeTrap.cellKey);
      setTrapsResolus(new Set(trapsResolusRef.current));
      setActiveTrap(null);
      trapActiveRef.current = false;
    } else {
      piegesRatesRef.current += 1;
      maybePlayMemo(memosConfig.current, 'mauvaise_reponse');
      speakSmart('Ce n\u2019est pas ça, retour au départ !');
      posRef.current = { r: 0, c: 0 };
      setPos({ r: 0, c: 0 });
      setVisitedSet(new Set(['0,0']));
      setActiveTrap(null);
      trapActiveRef.current = false;
    }
  }

  // Glissement RELATIF plutot que position absolue : ou que le doigt se
  // pose sur la grille, glisser dans une direction fait avancer le
  // personnage pas a pas dans cette direction - le doigt n'a plus besoin
  // d'etre exactement sur le personnage, donc il ne cache plus la vue sur
  // le chemin. Repris a l'identique de Chemin des Dizaines (retour de
  // Thierry : ce systeme fonctionne bien, a reappliquer ici plutot qu'une
  // croix directionnelle).
  const gridRef = useRef(null);
  const touchAnchorRef = useRef(null);
  const PAS_GLISSEMENT = MAZE_CELL_SIZE * 0.7;

  function onTouchStart(pageX, pageY) {
    touchAnchorRef.current = { x: pageX, y: pageY };
  }

  function onTouchMove(pageX, pageY) {
    if (!touchAnchorRef.current) {
      touchAnchorRef.current = { x: pageX, y: pageY };
      return;
    }
    const dx = pageX - touchAnchorRef.current.x;
    const dy = pageY - touchAnchorRef.current.y;
    if (Math.abs(dx) < PAS_GLISSEMENT && Math.abs(dy) < PAS_GLISSEMENT) return;

    const { r, c } = posRef.current;
    let nr = r, nc = c;
    if (Math.abs(dx) > Math.abs(dy)) {
      nc = c + (dx > 0 ? 1 : -1);
    } else {
      nr = r + (dy > 0 ? 1 : -1);
    }
    tryMoveTo(nr, nc);
    touchAnchorRef.current = { x: pageX, y: pageY };
  }

  if (sessionDone) {
    return (
      <SessionEndScreen
        profil={profil}
        summary={sessionSummary}
        navigation={navigation}
        onContinue={proceedToNextActivity}
      />
    );
  }

  if (loading || !cells) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.mossDeep} />
      </View>
    );
  }

  return (
    <ScrollView scrollEnabled={false} contentContainerStyle={[styles.gameScreenScroll, { backgroundColor: '#DCD3E8', paddingTop: 6, paddingBottom: 6 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, marginBottom: 4 }}>
        <Pressable onPress={() => navigation.goBack()}>
          <Text style={styles.back}>‹</Text>
        </Pressable>
        {calibPhase === 'calibrating' ? <TestNiveauPill /> : (
          <Text style={{ fontSize: 15, fontWeight: '800', color: colors.ink, marginLeft: 6, flex: 1 }}>🌀 Le Labyrinthe de la Grotte</Text>
        )}
        {calibPhase === 'play' && (
          <Pressable
            onPress={() => {
              Alert.alert(
                'Refaire le calibrage ?',
                "On va refaire quelques labyrinthes pour retrouver le bon niveau. C'est rapide !",
                [
                  { text: 'Annuler', style: 'cancel' },
                  {
                    text: 'Oui, on y va !',
                    onPress: () => {
                      const base = Math.min(gameMaxRung, rungFromGradeAndPalier(profil.niveau_defaut, 1));
                      calibCurrentRungRef.current = base;
                      calibStepPhaseRef.current = 'montee';
                      calibRoundsMonteeRef.current = 0;
                      calibRoundsDescenteRef.current = 0;
                      setCalibRoundIndex(0);
                      setCalibPhase('calibrating');
                      loadMaze(base);
                    },
                  },
                ]
              );
            }}
            hitSlop={10}
          >
            <Text style={{ fontSize: 18 }}>🔄</Text>
          </Pressable>
        )}
      </View>

      {calibPhase === 'calibrating' && (
        <Text style={{ textAlign: 'center', color: colors.mossDeep, fontWeight: '700', marginBottom: 4 }}>
          Manche {calibRoundIndex + 1}
        </Text>
      )}

      <NiveauBadge rung={rung} />
      {toastNiveau != null && <NiveauSuperieurToast rung={toastNiveau} />}

      <MazeGridVisual
        cells={cells}
        rows={rows}
        cols={cols}
        pos={pos}
        start={{ r: 0, c: 0 }}
        treasure={treasure}
        visitedSet={visitedSet}
        trapCells={trapCellsRef.current}
        trapsResolus={trapsResolus}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        gridRef={gridRef}
        onLockScroll={setScrollLocked}
      />

      <TrapQuestionModal
        visible={activeTrap != null}
        trapData={activeTrap}
        onAnswer={handleTrapAnswer}
      />
    </ScrollView>
  );
}

// ============================================================
// L'Expedition du Monde (zone "geographie") - meme moteur de labyrinthe
// que Le Labyrinthe de la Grotte (generation, glissement au doigt,
// cases-question sur le chemin), mais habille en exploration du monde :
// le tresor devient un "trophee" a rapporter, et les questions posees en
// chemin viennent directement du contenu deja existant de Le Monde en
// Capitales (drapeaux/capitales/langues), au meme niveau que l'enfant y a
// deja atteint - aucun nouveau contenu a creer, juste un nouvel habillage
// du moteur qui marche deja tres bien (Jules et Emma jouent tous les deux
// beaucoup plus au Labyrinthe qu'aux jeux de type quiz classique).
// ============================================================

// Va chercher une question de geographie adaptee au vrai niveau de
// l'enfant sur Le Monde en Capitales (meme principe que fetchTrapQuestion
// pour le Labyrinthe, mais toujours la meme source ici) - reutilise
// buildGeoPrompt telle quelle, qui sait deja construire la question pour
// chaque type de contenu (drapeau, capitale, langue, animal, monument...)
// quel que soit le niveau scolaire.
async function fetchMondeQuestion(profil) {
  try {
    const { data: jeu } = await supabase.from('mini_jeux').select('id').eq('code', 'monde_capitales').single();
    if (!jeu) return null;
    const { data: prog } = await supabase
      .from('progression')
      .select('palier_actuel')
      .eq('profil_id', profil.id)
      .eq('mini_jeu_id', jeu.id)
      .maybeSingle();
    const rung = prog?.palier_actuel ?? rungFromGradeAndPalier(profil.niveau_defaut, 1);
    const { niveau, palier } = gradeAndPalierFromRung(rung);
    const { data: contenu } = await supabase
      .from('contenu_mini_jeu')
      .select('donnees')
      .eq('mini_jeu_id', jeu.id)
      .eq('niveau', niveau)
      .eq('palier', palier)
      .eq('actif', true);
    if (!contenu || contenu.length === 0) return null;
    const pick = contenu[Math.floor(Math.random() * contenu.length)].donnees;
    const built = buildGeoPrompt(pick);
    if (!built.options || built.options.length === 0 || built.correct == null) return null;
    return {
      question: built.promptText,
      icon: built.icon ?? null,
      options: shuffle(built.options),
      bonneReponse: built.correct,
    };
  } catch (e) {
    return null;
  }
}

function MondeQuestionModal({ visible, trapData, onAnswer }) {
  useEffect(() => {
    if (!visible || !trapData) return;
    let cancelled = false;
    (async () => {
      await speakSmart(trapData.question);
      for (const opt of trapData.options) {
        if (cancelled) return;
        await speakSmart(String(opt));
      }
    })();
    return () => { cancelled = true; Speech.stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, trapData]);

  if (!trapData) return null;
  return (
    <Modal visible={visible} animationType="fade" transparent>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
            <Text style={styles.modalTitle}>{trapData.monster ? '👾 Un monstre bloque la route !' : '🧭 Une étape du voyage !'}</Text>
          </View>
          {trapData.icon ? (
            <Text style={{ fontSize: 96, textAlign: 'center', marginVertical: 6 }}>{trapData.icon}</Text>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 16 }}>
            <Text style={{ flex: 1, textAlign: 'center', fontSize: 16, color: colors.ink }}>
              {trapData.question}
            </Text>
            <Pressable onPress={() => speakSmart(trapData.question)} hitSlop={8}>
              <Text style={{ fontSize: 18 }}>🎤</Text>
            </Pressable>
          </View>
          <View style={{ gap: 10 }}>
            {trapData.options.map((opt, i) => (
              <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Pressable
                  style={[styles.button, { flex: 1, marginTop: 0 }]}
                  onPress={() => onAnswer(reponsesEquivalentes(opt, trapData.bonneReponse))}
                >
                  <Text style={[styles.buttonText, { fontSize: uniformOptionFontSize(opt), textAlign: 'center' }]} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>{String(opt)}</Text>
                </Pressable>
                <Pressable onPress={() => speakSmart(String(opt))} hitSlop={8}>
                  <Text style={{ fontSize: 16 }}>🎤</Text>
                </Pressable>
              </View>
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
}

async function assurerMiniJeuExpeditionMonde() {
  try {
    const { data: existant } = await supabase.from('mini_jeux').select('id').eq('code', 'expedition_monde').maybeSingle();
    if (existant) return existant.id;
    const { data: cree } = await supabase
      .from('mini_jeux')
      .insert({ code: 'expedition_monde', nom: "L'Expédition du Monde", competence: 'geographie', est_bonus: false })
      .select('id')
      .maybeSingle();
    return cree?.id ?? null;
  } catch (e) {
    return null; // non bloquant : le jeu reste jouable en mode local si l'enregistrement echoue
  }
}

const EXPEDITION_CELL_SIZE = 28; // cases plus petites que le Labyrinthe de la Grotte : labyrinthe plus grand et plus complexe

function ExpeditionMondeScreen({ route, navigation }) {
  const [scrollLocked, setScrollLocked] = useState(false);
  const memosConfig = useRef(null);
  useEffect(() => { fetchMemosConfig(route.params.profil.famille_id).then((cfg) => { memosConfig.current = cfg; }); }, []);
  useEffect(() => { stopBgMusic(); }, []);

  const { profil } = route.params;
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const gameMaxRung = rungFromGradeAndPalier('6e', 3);
  const { rows, cols } = useMemo(
    () => mazeGridDimensionsForScreen(screenWidth, screenHeight - 85, EXPEDITION_CELL_SIZE),
    [screenWidth, screenHeight]
  );
  const [miniJeuId, setMiniJeuId] = useState(null);
  const [rung, setRung] = useState(() => rungFromGradeAndPalier(profil.niveau_defaut, 1));
  const toastNiveau = useNiveauSuperieurDetector(rung, miniJeuId, profil.id);
  const [cells, setCells] = useState(null);
  const [pos, setPos] = useState({ r: 0, c: 0 });
  const [treasure, setTreasure] = useState({ r: 0, c: 0 });
  const [visitedSet, setVisitedSet] = useState(() => new Set());
  const [trapsResolus, setTrapsResolus] = useState(() => new Set());
  const [activeTrap, setActiveTrap] = useState(null);
  const [monsters, setMonsters] = useState([]);
  const monstersRef = useRef([]);
  const monstreImmuniseJusquaRef = useRef(0);
  const [loading, setLoading] = useState(true);
  const [sessionDone, setSessionDone] = useState(false);
  const [sessionSummary, setSessionSummary] = useState(null);
  const startedAt = useRef(Date.now());
  const cellsRef = useRef(null);
  const posRef = useRef({ r: 0, c: 0 });
  const treasureRef = useRef({ r: 0, c: 0 });
  const finishedRef = useRef(false);
  const stepsCountRef = useRef(0);
  const targetDistRef = useRef(0);
  const trapCellsRef = useRef([]);
  const trapsResolusRef = useRef(new Set());
  const trapActiveRef = useRef(false);
  const piegesRatesRef = useRef(0);

  const [calibPhase, setCalibPhase] = useState('checking');
  const [calibRoundIndex, setCalibRoundIndex] = useState(0);
  const calibCurrentRungRef = useRef(1);
  const calibStepPhaseRef = useRef('montee');
  const calibRoundsMonteeRef = useRef(0);
  const calibRoundsDescenteRef = useRef(0);
  const CALIB_SAUTS_MONTEE = [3, 6, 6];

  const loadMaze = useCallback((currentRung) => {
    setLoading(true);
    const generated = generateMazeWalls(rows, cols, currentRung, gameMaxRung, 0.06);
    const dist = bfsDistances(generated, rows, cols, 0, 0);
    const t = pickTreasureForRung(dist, rows, cols, currentRung, gameMaxRung, 0.7);
    const chemin = bfsPath(generated, dist, 0, 0, t.r, t.c);
    const pieges = pickTrapCells(chemin, currentRung, 2, 6);
    // Monstres : 1 au debut, jusqu'a 3 aux niveaux eleves. Ils patrouillent
    // dans les couloirs, loin du depart ; les toucher declenche une question.
    let maxDist = 0;
    for (let rr = 0; rr < rows; rr++) for (let cc = 0; cc < cols; cc++) if (dist[rr][cc] > maxDist) maxDist = dist[rr][cc];
    const candidats = [];
    for (let rr = 0; rr < rows; rr++) for (let cc = 0; cc < cols; cc++) {
      if (dist[rr][cc] >= maxDist * 0.35 && !(rr === t.r && cc === t.c)) candidats.push({ r: rr, c: cc });
    }
    const nbMonstres = Math.min(3, 1 + Math.floor(currentRung / 8));
    const EMOJIS_MONSTRES = ['👾', '🐲', '🦖'];
    const monstresInit = shuffle(candidats).slice(0, nbMonstres).map((m, i) => ({ ...m, prev: null, emoji: EMOJIS_MONSTRES[i % EMOJIS_MONSTRES.length] }));
    monstersRef.current = monstresInit;
    monstreImmuniseJusquaRef.current = Date.now() + 2500;
    setMonsters(monstresInit);
    cellsRef.current = generated;
    posRef.current = { r: 0, c: 0 };
    treasureRef.current = { r: t.r, c: t.c };
    targetDistRef.current = t.targetDist;
    trapCellsRef.current = pieges;
    trapsResolusRef.current = new Set();
    finishedRef.current = false;
    stepsCountRef.current = 0;
    piegesRatesRef.current = 0;
    setCells(generated);
    setPos({ r: 0, c: 0 });
    setTreasure({ r: t.r, c: t.c });
    setVisitedSet(new Set(['0,0']));
    setTrapsResolus(new Set());
    setActiveTrap(null);
    trapActiveRef.current = false;
    speakSmart('Fais glisser ton doigt pour explorer la carte et rapporter le trophée ! Réponds bien aux questions du monde en chemin.');
    setLoading(false);
  }, [rows, cols, gameMaxRung]);

  useEffect(() => {
    (async () => {
      const jeuId = await assurerMiniJeuExpeditionMonde();
      if (!jeuId) return;
      setMiniJeuId(jeuId);

      const { data: prog } = await supabase
        .from('progression')
        .select('palier_actuel')
        .eq('profil_id', profil.id)
        .eq('mini_jeu_id', jeuId)
        .maybeSingle();

      if (!prog) {
        const base = Math.min(gameMaxRung, rungFromGradeAndPalier(profil.niveau_defaut, 1));
        calibCurrentRungRef.current = base;
        calibStepPhaseRef.current = 'montee';
        calibRoundsMonteeRef.current = 0;
        calibRoundsDescenteRef.current = 0;
        setCalibRoundIndex(0);
        setCalibPhase('calibrating');
        loadMaze(base);
        return;
      }

      const startRung = Math.min(prog.palier_actuel, gameMaxRung);
      setRung(startRung);
      setCalibPhase('play');
      loadMaze(startRung);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profil.id, rows, cols]);

  function terminerCalibrage(finalRung) {
    (async () => {
      try {
        await supabase.from('progression').upsert(
          {
            profil_id: profil.id,
            mini_jeu_id: miniJeuId,
            palier_actuel: finalRung,
            details: { streak: 0 },
            temps_reference_secondes: null,
            echecs_consecutifs: 0,
          },
          { onConflict: 'profil_id,mini_jeu_id' }
        );
      } catch (e) {
        // Non bloquant.
      }
    })();
    setRung(finalRung);
    setCalibPhase('play');
    loadMaze(finalRung);
  }

  function handleCalibrationResult(isCorrect) {
    setCalibRoundIndex((i) => i + 1);
    if (calibStepPhaseRef.current === 'montee') {
      calibRoundsMonteeRef.current += 1;
      if (!isCorrect) {
        calibStepPhaseRef.current = 'descente';
        calibCurrentRungRef.current = Math.max(1, calibCurrentRungRef.current - 3);
        loadMaze(calibCurrentRungRef.current);
        return;
      }
      if (calibRoundsMonteeRef.current >= 3) {
        terminerCalibrage(Math.min(gameMaxRung, calibCurrentRungRef.current));
        return;
      }
      const saut = CALIB_SAUTS_MONTEE[calibRoundsMonteeRef.current] ?? 6;
      calibCurrentRungRef.current = Math.min(gameMaxRung, calibCurrentRungRef.current + saut);
      loadMaze(calibCurrentRungRef.current);
      return;
    }

    calibRoundsDescenteRef.current += 1;
    if (isCorrect) {
      terminerCalibrage(Math.min(gameMaxRung, calibCurrentRungRef.current));
      return;
    }
    if (calibRoundsDescenteRef.current >= 2) {
      terminerCalibrage(Math.min(gameMaxRung, calibCurrentRungRef.current));
      return;
    }
    calibCurrentRungRef.current = Math.max(1, calibCurrentRungRef.current - 3);
    loadMaze(calibCurrentRungRef.current);
  }

  async function finishSession() {
    if (!miniJeuId || finishedRef.current) return;
    finishedRef.current = true;
    const durationSeconds = Math.round((Date.now() - startedAt.current) / 1000);
    const newRung = Math.min(gameMaxRung, rung + 1);
    const precomputedRung = {
      newRung,
      direction: newRung > rung ? 'up' : 'same',
      raison: newRung > rung ? 'parfait_rapide' : 'encore_un_effort',
    };
    const summary = await completeSession({
      profil, miniJeuId, currentRung: rung,
      erreursTotal: 0,
      dureeSecondes: durationSeconds,
      totalRounds: Math.max(1, targetDistRef.current),
      startedAt: startedAt.current,
      maxRung: gameMaxRung,
      precomputedRung,
    });
    setSessionSummary(summary);
    setSessionDone(true);
  }

  function proceedToNextActivity() {
    const newRung = sessionSummary?.newRung ?? rung;
    setSessionDone(false);
    startedAt.current = Date.now();
    setRung(newRung);
    loadMaze(newRung);
  }

  function deplacerMonstre(m) {
    const cs = cellsRef.current;
    const voisins = [[-1, 0], [1, 0], [0, -1], [0, 1]]
      .map(([dr, dc]) => ({ r: m.r + dr, c: m.c + dc, dr, dc }))
      .filter((n) => n.r >= 0 && n.r < rows && n.c >= 0 && n.c < cols && canMove(cs, m.r, m.c, n.dr, n.dc))
      .filter((n) => !(n.r === 0 && n.c === 0) && !(n.r === treasureRef.current.r && n.c === treasureRef.current.c));
    if (voisins.length === 0) return m;
    // Evite de repartir d'ou il vient, sauf en cul-de-sac.
    const sansRetour = voisins.filter((n) => !(m.prev && n.r === m.prev.r && n.c === m.prev.c));
    const choix = sansRetour.length > 0 ? sansRetour : voisins;
    const n = choix[Math.floor(Math.random() * choix.length)];
    return { ...m, r: n.r, c: n.c, prev: { r: m.r, c: m.c } };
  }

  function repositionnerMonstre(index) {
    const p = posRef.current;
    const loin = [];
    for (let rr = 0; rr < rows; rr++) for (let cc = 0; cc < cols; cc++) {
      if (Math.abs(rr - p.r) + Math.abs(cc - p.c) >= 8 && !(rr === treasureRef.current.r && cc === treasureRef.current.c) && !(rr === 0 && cc === 0)) loin.push({ r: rr, c: cc });
    }
    if (loin.length === 0) return;
    const n = loin[Math.floor(Math.random() * loin.length)];
    const copie = [...monstersRef.current];
    if (copie[index]) copie[index] = { ...copie[index], r: n.r, c: n.c, prev: null };
    monstersRef.current = copie;
    setMonsters(copie);
  }

  function verifierContactMonstre() {
    if (finishedRef.current || trapActiveRef.current) return;
    if (Date.now() < monstreImmuniseJusquaRef.current) return;
    const p = posRef.current;
    const idx = monstersRef.current.findIndex((m) => m.r === p.r && m.c === p.c);
    if (idx < 0) return;
    trapActiveRef.current = true;
    (async () => {
      const question = await fetchMondeQuestion(profil);
      if (question) {
        setActiveTrap({ ...question, monster: true, monsterIndex: idx, cellKey: null });
      } else {
        trapActiveRef.current = false;
        monstreImmuniseJusquaRef.current = Date.now() + 2000;
      }
    })();
  }

  useEffect(() => {
    if (calibPhase === 'checking') return undefined;
    const id = setInterval(() => {
      if (finishedRef.current || trapActiveRef.current || !cellsRef.current || monstersRef.current.length === 0) return;
      const suivants = monstersRef.current.map(deplacerMonstre);
      monstersRef.current = suivants;
      setMonsters(suivants);
      verifierContactMonstre();
    }, 800);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calibPhase, rows, cols]);

  function tryMoveTo(r, c) {
    if (finishedRef.current || !cellsRef.current || trapActiveRef.current) return;
    if (r < 0 || r >= rows || c < 0 || c >= cols) return;
    const { r: pr, c: pc } = posRef.current;
    if (r === pr && c === pc) return;
    const dr = r - pr, dc = c - pc;
    if (Math.abs(dr) + Math.abs(dc) !== 1) return;
    if (!canMove(cellsRef.current, pr, pc, dr, dc)) return;

    posRef.current = { r, c };
    stepsCountRef.current += 1;
    setPos({ r, c });
    setVisitedSet((prev) => {
      const next = new Set(prev);
      next.add(`${r},${c}`);
      return next;
    });

    if (r === treasureRef.current.r && c === treasureRef.current.c) {
      speakSmart('Bravo, tu as rapporté le trophée du voyage !');
      if (calibPhase === 'calibrating') {
        const isCorrect = piegesRatesRef.current === 0;
        setTimeout(() => handleCalibrationResult(isCorrect), 500);
      } else {
        setTimeout(finishSession, 500);
      }
      return;
    }

    const surUnPiege = trapCellsRef.current.some((p) => p.r === r && p.c === c);
    const dejaResolu = trapsResolusRef.current.has(`${r},${c}`);
    if (surUnPiege && !dejaResolu) {
      trapActiveRef.current = true;
      (async () => {
        const question = await fetchMondeQuestion(profil);
        if (question) {
          setActiveTrap({ ...question, cellKey: `${r},${c}` });
        } else {
          trapActiveRef.current = false;
        }
      })();
    } else {
      verifierContactMonstre();
    }
  }

  function handleTrapAnswer(correct) {
    if (!activeTrap) return;
    if (activeTrap.monster) {
      const idx = activeTrap.monsterIndex;
      monstreImmuniseJusquaRef.current = Date.now() + 2500;
      if (correct) {
        maybePlayMemo(memosConfig.current, 'bonne_reponse');
        speakSmart('Bravo, le monstre s’enfuit !');
        repositionnerMonstre(idx);
      } else {
        piegesRatesRef.current += 1;
        maybePlayMemo(memosConfig.current, 'mauvaise_reponse');
        speakSmart('Ce n’est pas ça, le monstre te renvoie au départ !');
        posRef.current = { r: 0, c: 0 };
        setPos({ r: 0, c: 0 });
        setVisitedSet(new Set(['0,0']));
        repositionnerMonstre(idx);
      }
      setActiveTrap(null);
      trapActiveRef.current = false;
      return;
    }
    if (correct) {
      maybePlayMemo(memosConfig.current, 'bonne_reponse');
      speakSmart('Bravo, bonne réponse !');
      trapsResolusRef.current.add(activeTrap.cellKey);
      setTrapsResolus(new Set(trapsResolusRef.current));
      setActiveTrap(null);
      trapActiveRef.current = false;
    } else {
      piegesRatesRef.current += 1;
      maybePlayMemo(memosConfig.current, 'mauvaise_reponse');
      speakSmart('Ce n’est pas ça, retour au départ !');
      posRef.current = { r: 0, c: 0 };
      setPos({ r: 0, c: 0 });
      setVisitedSet(new Set(['0,0']));
      setActiveTrap(null);
      trapActiveRef.current = false;
    }
  }

  const gridRef = useRef(null);
  const touchAnchorRef = useRef(null);
  const PAS_GLISSEMENT = EXPEDITION_CELL_SIZE * 0.7;

  function onTouchStart(pageX, pageY) {
    touchAnchorRef.current = { x: pageX, y: pageY };
  }

  function onTouchMove(pageX, pageY) {
    if (!touchAnchorRef.current) {
      touchAnchorRef.current = { x: pageX, y: pageY };
      return;
    }
    const dx = pageX - touchAnchorRef.current.x;
    const dy = pageY - touchAnchorRef.current.y;
    if (Math.abs(dx) < PAS_GLISSEMENT && Math.abs(dy) < PAS_GLISSEMENT) return;

    const { r, c } = posRef.current;
    let nr = r, nc = c;
    if (Math.abs(dx) > Math.abs(dy)) {
      nc = c + (dx > 0 ? 1 : -1);
    } else {
      nr = r + (dy > 0 ? 1 : -1);
    }
    tryMoveTo(nr, nc);
    touchAnchorRef.current = { x: pageX, y: pageY };
  }

  if (sessionDone) {
    return (
      <SessionEndScreen
        profil={profil}
        summary={sessionSummary}
        navigation={navigation}
        onContinue={proceedToNextActivity}
      />
    );
  }

  if (loading || !cells) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.mossDeep} />
      </View>
    );
  }

  return (
    <ScrollView scrollEnabled={false} contentContainerStyle={[styles.gameScreenScroll, { backgroundColor: '#DFF1FB', paddingTop: 6, paddingBottom: 6 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, marginBottom: 4 }}>
        <Pressable onPress={() => navigation.goBack()}>
          <Text style={styles.back}>‹</Text>
        </Pressable>
        {calibPhase === 'calibrating' ? <TestNiveauPill /> : (
          <Text style={{ fontSize: 15, fontWeight: '800', color: colors.ink, marginLeft: 6, flex: 1 }}>🧭 L’Expédition du Monde</Text>
        )}
        {calibPhase === 'play' && (
          <Pressable
            onPress={() => {
              Alert.alert(
                'Refaire le calibrage ?',
                "On va refaire quelques voyages pour retrouver le bon niveau. C'est rapide !",
                [
                  { text: 'Annuler', style: 'cancel' },
                  {
                    text: 'Oui, on y va !',
                    onPress: () => {
                      const base = Math.min(gameMaxRung, rungFromGradeAndPalier(profil.niveau_defaut, 1));
                      calibCurrentRungRef.current = base;
                      calibStepPhaseRef.current = 'montee';
                      calibRoundsMonteeRef.current = 0;
                      calibRoundsDescenteRef.current = 0;
                      setCalibRoundIndex(0);
                      setCalibPhase('calibrating');
                      loadMaze(base);
                    },
                  },
                ]
              );
            }}
            hitSlop={10}
          >
            <Text style={{ fontSize: 18 }}>🔄</Text>
          </Pressable>
        )}
      </View>

      {calibPhase === 'calibrating' && (
        <Text style={{ textAlign: 'center', color: colors.mossDeep, fontWeight: '700', marginBottom: 4 }}>
          Manche {calibRoundIndex + 1}
        </Text>
      )}

      <NiveauBadge rung={rung} />
      {toastNiveau != null && <NiveauSuperieurToast rung={toastNiveau} />}

      <MazeGridVisual
        cells={cells}
        rows={rows}
        cols={cols}
        pos={pos}
        start={{ r: 0, c: 0 }}
        treasure={treasure}
        visitedSet={visitedSet}
        trapCells={trapCellsRef.current}
        trapsResolus={trapsResolus}
        cellSize={EXPEDITION_CELL_SIZE}
        showTraps
        monsters={monsters}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        gridRef={gridRef}
        onLockScroll={setScrollLocked}
      />

      <MondeQuestionModal
        visible={activeTrap != null}
        trapData={activeTrap}
        onAnswer={handleTrapAnswer}
      />
    </ScrollView>
  );
}

// ============================================================
// Le Mahjong des Savoirs (zone "lecture") - mahjong en pyramide a cartes
// qui se recouvrent partiellement, avec des tas de cartes cachees et des
// jokers : on retire deux cartes LIBRES qui vont ensemble (calcul <->
// resultat, image <-> mot, singulier <-> pluriel...). Chaque plateau est soit de
// maths, soit de francais, soit "surprise" (les deux), choisi selon ce
// que l'enfant a fait avant : alternance par defaut, et plus souvent la
// matiere ou il a le plus d'erreurs. Un niveau (cran) par matiere, qui
// monte ou descend selon les erreurs de chaque plateau. Etoiles, rangs et
// cadeaux tous les 5 plateaux. Tout le contenu est genere par le code :
// rien a creer en base.
// ============================================================

let mjIdCounter = 0;

function mjSpeakMath(t) {
  return String(t)
    .replace(/\+/g, ' plus ')
    .replace(/−/g, ' moins ')
    .replace(/×/g, ' fois ')
    .replace(/÷/g, ' divisé par ')
    .replace(/%/g, ' pour cent')
    .replace(/²/g, ' au carré')
    .replace(/\//g, ' sur ')
    .replace(/\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// "texte|voix" -> { t: texte affiche, v: texte lu a voix haute (null = muet) }
function mjTile(str, isMaths, mute) {
  const s = String(str);
  const i = s.indexOf('|');
  const t = i >= 0 ? s.slice(0, i) : s;
  const vv = i >= 0 ? s.slice(i + 1) : null;
  const v = mute ? null : (vv ?? (isMaths ? mjSpeakMath(t) : t));
  return { t, v };
}

// Une paire de maths adaptee au cran (1 = MS ... 24 = 6e) : [carteA, carteB].
function mjMathsPair(rung) {
  const rr = Math.max(1, Math.min(MAX_CONTENT_RUNG, rung));
  const g = Math.floor((rr - 1) / 3);
  const p = ((rr - 1) % 3) + 1;
  const r = (n) => Math.floor(Math.random() * n);
  const between = (a, b) => a + r(b - a + 1);
  const pick = (arr) => arr[r(arr.length)];
  const S = String;
  switch (g) {
    case 0: { // MS : chiffre <-> quantite, quantite <-> quantite (dessins differents)
      const n = between(1, p === 1 ? 5 : p === 2 ? 8 : 10);
      const PICTOS = [['●', 'des points'], ['🍎', 'des pommes'], ['⭐', 'des étoiles'], ['🐟', 'des poissons'], ['🌸', 'des fleurs']];
      const draw = (pc) => (n > 5 ? pc[0].repeat(5) + '\n' + pc[0].repeat(n - 5) : pc[0].repeat(n)) + '|' + pc[1];
      const i1 = r(PICTOS.length);
      let i2 = r(PICTOS.length - 1);
      if (i2 >= i1) i2 += 1;
      const mode = r(3);
      if (mode === 0) return [S(n), draw(PICTOS[i1]), S(n)];
      if (mode === 1) return [draw(PICTOS[i1]), draw(PICTOS[i2]), S(n)];
      return [draw(PICTOS[i1]), S(n), S(n)];
    }
    case 1: { // GS : petites additions
      const max = p === 1 ? 8 : p === 2 ? 10 : 12;
      const a = between(1, max - 1);
      const b = between(1, max - a);
      return [`${a}+${b}`, S(a + b)];
    }
    case 2: { // CP : additions / soustractions jusqu'a 20
      const mode = p === 1 ? 0 : p === 2 ? 1 : r(2);
      if (mode === 0) {
        const a = between(3, 14);
        const b = between(2, 20 - a);
        return [`${a}+${b}`, S(a + b)];
      }
      const a = between(6, 20);
      const b = between(2, a - 2);
      return [`${a}−${b}`, S(a - b)];
    }
    case 3: { // CE1 : additions a 2 chiffres, doubles/moities, tables 2-5-10
      if (p === 1) {
        const a = between(11, 60);
        const b = between(5, 35);
        return [`${a}+${b}`, S(a + b)];
      }
      if (p === 2) {
        const n = between(6, 40);
        return r(2) === 0 ? [`double de ${n}`, S(2 * n)] : [`moitié de ${2 * n}`, S(n)];
      }
      return [`${pick([2, 5, 10])}×${between(3, 9)}`, null];
    }
    case 4: { // CE2 : tables de multiplication
      if (p === 1) return [`${between(2, 5)}×${between(2, 9)}`, null];
      if (p === 2) return [`${between(6, 9)}×${between(3, 9)}`, null];
      if (r(2) === 0) return [`${between(12, 25)}×${between(2, 5)}`, null];
      const a = between(120, 480);
      const b = between(35, 99);
      return [`${a}+${b}`, S(a + b)];
    }
    case 5: { // CM1 : divisions, fractions <-> decimaux
      if (p === 1) {
        const x = between(2, 9);
        const y = between(2, 9);
        return [`${x * y}÷${x}`, S(y)];
      }
      if (p === 2) {
        return pick([['1/2', '0,5'], ['1/4', '0,25'], ['3/4', '0,75'], ['1/10', '0,1'], ['1/5', '0,2'], ['2/5', '0,4'], ['3/10', '0,3'], ['1/20', '0,05'], ['4/5', '0,8'], ['7/10', '0,7']]);
      }
      return [`${between(12, 19)}×${between(3, 9)}`, null];
    }
    case 6: { // CM2 : fractions <-> pourcentages, pourcentage d'un nombre
      if (p === 1) {
        return pick([['1/2', '50%'], ['1/4', '25%'], ['3/4', '75%'], ['1/5', '20%'], ['1/10', '10%'], ['2/5', '40%'], ['3/5', '60%'], ['4/5', '80%'], ['3/10', '30%'], ['7/10', '70%']]);
      }
      if (p === 2) {
        const pc = pick([10, 20, 25, 50, 75]);
        const base = pick([40, 80, 100, 120, 200]);
        return [`${pc}% de ${base}`, S((pc * base) / 100)];
      }
      return [`${between(11, 19)}×${between(11, 19)}`, null];
    }
    default: { // 6e : carres, fractions d'un nombre, nombres relatifs
      if (p === 1) {
        const n = between(3, 12);
        return [`${n}²`, S(n * n)];
      }
      if (p === 2) {
        const den = pick([3, 4, 5, 6]);
        const num = between(1, den - 1);
        const k = between(2, 9);
        return [`${num}/${den} de ${den * k}`, S(num * k)];
      }
      const a = between(2, 9);
      const b = between(a + 1, 15);
      return r(2) === 0 ? [`−${a}+${b}`, S(b - a)] : [`${a}−${b}`, `−${b - a}`];
    }
  }
}

// Banques de francais, de la plus facile a la plus difficile. Chaque entree :
// [carteA, carteB, muetB]. "texte|voix" : texte affiche | texte lu.
// muetB = la carte B n'est pas lue (l'enfant doit LIRE le mot).
const MJ_LETTRES = ['A', 'E', 'I', 'O', 'U', 'L', 'M', 'S', 'P', 'R', 'T', 'B', 'D', 'F', 'N', 'C', 'G', 'V', 'Z', 'H', 'J', 'K', 'Q', 'W', 'X', 'Y'];
const MJ_FR_BANKS = [
  // MS : majuscule <-> minuscule
  MJ_LETTRES.map((L) => [L, L.toLowerCase()]),
  // GS : image <-> premiere lettre
  [
    ['🐱|chat', 'C|la lettre C'], ['🌙|lune', 'L|la lettre L'], ['🏠|maison', 'M|la lettre M'], ['☀️|soleil', 'S|la lettre S'],
    ['🍎|pomme', 'P|la lettre P'], ['🌹|rose', 'R|la lettre R'], ['🚗|voiture', 'V|la lettre V'], ['🍌|banane', 'B|la lettre B'],
    ['🐘|éléphant', 'E|la lettre E'], ['🍓|fraise', 'F|la lettre F'], ['🐸|grenouille', 'G|la lettre G'], ['🐻|ours', 'O|la lettre O'],
    ['🌳|arbre', 'A|la lettre A'], ['🐢|tortue', 'T|la lettre T'], ['🐉|dragon', 'D|la lettre D'],
  ],
  // CP : image <-> mot ecrit (lire !), puis son <-> image
  [
    ['🐱|chat', 'chat', true], ['🌙|lune', 'lune', true], ['🏠|maison', 'maison', true], ['☀️|soleil', 'soleil', true],
    ['🍎|pomme', 'pomme', true], ['🐟|poisson', 'poisson', true], ['🌹|rose', 'rose', true], ['🚗|voiture', 'voiture', true],
    ['🐘|éléphant', 'éléphant', true], ['🍌|banane', 'banane', true], ['🐶|chien', 'chien', true], ['🦁|lion', 'lion', true],
    ['🍓|fraise', 'fraise', true], ['🚲|vélo', 'vélo', true], ['🎈|ballon', 'ballon', true], ['🥕|carotte', 'carotte', true],
    ['🐴|cheval', 'cheval', true], ['🐸|grenouille', 'grenouille', true], ['🐻|ours', 'ours', true], ['⭐|étoile', 'étoile', true],
    ['🌳|arbre', 'arbre', true], ['🐢|tortue', 'tortue', true], ['✈️|avion', 'avion', true], ['🥖|pain', 'pain', true],
    ['ch|le son ch', '🚿|douche'], ['ou|le son ou', '🦉|hibou'], ['on|le son on', '🎈|ballon'], ['an|le son an', '🍌|banane'],
    ['in|le son in', '🍇|raisin'], ['oi|le son oi', '🐦|oiseau'], ['eau|le son o', '🎂|gâteau'], ['ph|le son f', '🐘|éléphant'],
    ['ai|le son è', '🥛|lait'], ['gn|le son gn', '🍄|champignon'],
  ],
  // CE1 : contraires, singulier <-> pluriel
  [
    ['grand', 'petit'], ['chaud', 'froid'], ['haut', 'bas'], ['jour', 'nuit'], ['lent', 'rapide'], ['plein', 'vide'],
    ['joyeux', 'triste'], ['jeune', 'vieux'], ['ouvrir', 'fermer'], ['gros', 'maigre'], ['dur', 'mou'], ['sec', 'mouillé'],
    ['un chat', 'des chats'], ['une fleur', 'des fleurs'], ['un cheval', 'des chevaux'], ['un journal', 'des journaux'],
    ['un animal', 'des animaux'], ['un oiseau', 'des oiseaux'], ['un bijou', 'des bijoux'], ['un genou', 'des genoux'],
    ['un travail', 'des travaux'], ['un œil', 'des yeux'],
  ],
  // CE2 : masculin <-> feminin, synonymes, homophones
  [
    ['le lion', 'la lionne'], ['le chat', 'la chatte'], ['le roi', 'la reine'], ['un boulanger', 'une boulangère'],
    ['un acteur', 'une actrice'], ['un chanteur', 'une chanteuse'], ['le tigre', 'la tigresse'], ['un directeur', 'une directrice'],
    ['content', 'heureux'], ['rapide', 'vite'], ['beau', 'joli'], ['commencer', 'débuter'], ['grand', 'immense'],
    ['fatigué', 'épuisé'], ['cadeau', 'présent'], ['peur', 'frayeur'],
    ['Il ___ faim.|Il, bip, faim', 'a'], ['Je vais ___ l’école.|Je vais, bip, l’école', 'à'], ['Pain ___ beurre.|Pain, bip, beurre', 'et'],
    ['Il ___ gentil.|Il, bip, gentil', 'est'], ['___ chien dort.|bip, chien dort', 'Son'], ['Ils ___ gentils.|Ils, bip, gentils', 'sont'],
    ['___ mange.|bip, mange', 'On'], ['Ils ___ faim.|Ils, bip, faim', 'ont'], ['Thé ___ café ?|Thé, bip, café', 'ou'], ['___ es-tu ?|bip, es-tu', 'Où'],
  ],
  // CM1 : infinitif <-> conjugue, famille de mots, prefixes
  [
    ['chanter', 'nous chantons'], ['finir', 'ils finissent'], ['aller', 'je vais'], ['avoir', 'tu as'], ['être', 'nous sommes'],
    ['faire', 'vous faites'], ['prendre', 'je prends'], ['dire', 'vous dites'], ['venir', 'ils viennent'], ['pouvoir', 'je peux'],
    ['voir', 'nous voyons'], ['mettre', 'tu mets'], ['partir', 'elle part'], ['savoir', 'je sais'],
    ['dent', 'dentiste'], ['lait', 'laitier'], ['terre', 'terrestre'], ['jardin', 'jardinier'], ['fleur', 'fleuriste'],
    ['montagne', 'montagnard'], ['peur', 'peureux'], ['lune', 'lunaire'],
    ['possible', 'impossible'], ['heureux', 'malheureux'], ['lisible', 'illisible'], ['honnête', 'malhonnête'], ['patient', 'impatient'],
  ],
  // CM2 : participes passes, contraires difficiles, synonymes
  [
    ['manger', 'mangé'], ['finir', 'fini'], ['prendre', 'pris'], ['voir', 'vu'], ['faire', 'fait'], ['dire', 'dit'],
    ['mettre', 'mis'], ['écrire', 'écrit'], ['ouvrir', 'ouvert'], ['venir', 'venu'], ['boire', 'bu'], ['pouvoir', 'pu'],
    ['généreux', 'avare'], ['courageux', 'lâche'], ['ancien', 'moderne'], ['rare', 'fréquent'], ['visible', 'invisible'],
    ['accepter', 'refuser'], ['gagner', 'perdre'], ['robuste', 'solide'], ['hardi', 'audacieux'], ['minuscule', 'microscopique'],
    ['___ garçon est grand.|bip, garçon est grand', 'Ce'], ['Il ___ lave.|Il, bip, lave', 'se'], ['Il va ___.|Il va, bip', 'manger'], ['J’ai ___ le livre.|J’ai, bip, le livre', 'lu'],
  ],
  // 6e : vocabulaire de grammaire, temps des verbes
  [
    ['un verbe', 'mot qui dit une action'], ['un adjectif', 'mot qui décrit un nom'], ['un adverbe', 'mot qui précise le verbe'],
    ['un pronom', 'mot qui remplace un nom'], ['un synonyme', 'mot de sens proche'], ['un antonyme', 'mot de sens contraire'],
    ['un homonyme', 'mot qui sonne pareil'], ['le sujet', 'celui qui fait l’action'], ['un herbivore', 'mange des plantes'], ['un carnivore', 'mange de la viande'],
    ['je chante', 'présent'], ['je chantais', 'imparfait'], ['j’ai chanté', 'passé composé'], ['je chanterai', 'futur'],
    ['je chanterais', 'conditionnel'], ['chante !', 'impératif'],
  ],
];

// Construit les paires du plateau. key = ce qui fait que deux cartes vont
// ensemble : en maths, la VALEUR (2+3 et 1+4 et 5 vont tous ensemble) ; en
// francais, l'identifiant de la paire.
function mjBuildPairs(kind, rung, count) {
  const out = [];
  const textCount = {};
  const keyCount = {};
  const rr = Math.max(1, Math.min(MAX_CONTENT_RUNG, rung));
  const tryPush = (ta, tb, subj, key, strict) => {
    if (!ta.t || !tb.t || ta.t === tb.t) return false;
    const cap = strict ? 1 : 2;
    if ((textCount[ta.t] ?? 0) >= cap || (textCount[tb.t] ?? 0) >= cap) return false;
    if (!strict && (keyCount[key] ?? 0) >= 4) return false;
    textCount[ta.t] = (textCount[ta.t] ?? 0) + 1;
    textCount[tb.t] = (textCount[tb.t] ?? 0) + 1;
    keyCount[key] = (keyCount[key] ?? 0) + 1;
    mjIdCounter += 1;
    out.push({ id: `p${mjIdCounter}`, key: strict ? `p${mjIdCounter}` : `m:${key}`, subj, a: ta, b: tb });
    return true;
  };

  if (kind === 'maths') {
    let guard = 0;
    while (out.length < count && guard < 800) {
      guard += 1;
      // Si le niveau a trop peu de variantes pour remplir le plateau, on
      // pioche aussi un peu en dessous plutot que de bloquer.
      const useR = guard > 200 ? Math.max(1, rr - Math.floor(Math.random() * 4)) : rr;
      let [a, b, k] = mjMathsPair(useR);
      if (b == null) {
        const m = String(a).match(/^(\d+)×(\d+)$/);
        b = m ? String(Number(m[1]) * Number(m[2])) : '?';
      }
      const key = k ?? String(b).split('|')[0];
      tryPush(mjTile(a, true), mjTile(b, true), 'maths', String(key), false);
    }
    return out;
  }

  // Francais : banque du niveau (plus facile d'abord selon le palier), puis le
  // reste de la banque, puis les banques en dessous.
  const g = Math.floor((rr - 1) / 3);
  const p = ((rr - 1) % 3) + 1;
  const bank = MJ_FR_BANKS[Math.min(g, MJ_FR_BANKS.length - 1)];
  const take = p === 1 ? Math.ceil(bank.length * 0.5) : p === 2 ? Math.ceil(bank.length * 0.8) : bank.length;
  const candidates = [...shuffle(bank.slice(0, take)), ...shuffle(bank.slice(take))];
  for (let k = g - 1; k >= 0; k -= 1) candidates.push(...shuffle(MJ_FR_BANKS[k]));
  for (const [a, b, mute] of candidates) {
    if (out.length >= count) break;
    tryPush(mjTile(a, false, false), mjTile(b, false, !!mute), 'francais', '', true);
  }
  return out;
}

// Taille du plateau selon le niveau : beaucoup de cartes, plusieurs etages.
function mjProfile(rung) {
  if (rung <= 3) return { cols: 6, rows: 6, layers: 3, total: 36, piles: 1, depth: 3 };
  if (rung <= 6) return { cols: 7, rows: 6, layers: 3, total: 46, piles: 2, depth: 3 };
  if (rung <= 9) return { cols: 7, rows: 7, layers: 4, total: 58, piles: 2, depth: 3 };
  if (rung <= 12) return { cols: 8, rows: 7, layers: 4, total: 70, piles: 3, depth: 3 };
  if (rung <= 15) return { cols: 8, rows: 8, layers: 4, total: 84, piles: 3, depth: 4 };
  if (rung <= 21) return { cols: 8, rows: 8, layers: 5, total: 98, piles: 4, depth: 4 };
  return { cols: 8, rows: 9, layers: 5, total: 112, piles: 4, depth: 4 };
}

// Plateau irregulier a recouvrement partiel : l'etage 0 est une forme
// organique, les etages du dessus se posent en alignement ou decales d'une
// demi-carte (x, y en DEMI-cartes). Les "tas" (p = numero du tas, k = rang
// dans le tas, 0 = dessus) sont des piles au milieu : seule la carte du
// dessus est visible.
function mjBuildLayout(prof) {
  const { cols, rows, layers, total, piles, depth } = prof;
  const FR = [0.46, 0.28, 0.16, 0.07, 0.03].slice(0, layers);
  const sum = FR.reduce((a, b) => a + b, 0);
  const key = (c, r) => `${c},${r}`;
  const nb = (c, r) => [[c + 1, r], [c - 1, r], [c, r + 1], [c, r - 1]];
  const set = new Set();
  set.add(key(Math.floor(cols / 2), Math.floor(rows / 2)));
  const cellsTarget = Math.min(cols * rows, Math.max(8, Math.round((total * FR[0]) / sum) - piles * (depth - 1)));
  let guard = 0;
  while (set.size < cellsTarget && guard < 2000) {
    guard += 1;
    const frontier = [];
    set.forEach((k) => {
      const [c, r] = k.split(',').map(Number);
      nb(c, r).forEach(([a, b]) => {
        if (a >= 0 && a < cols && b >= 0 && b < rows && !set.has(key(a, b))) frontier.push([a, b]);
      });
    });
    if (!frontier.length) break;
    let best = null;
    let bestScore = -1;
    for (let q = 0; q < 3; q += 1) {
      const [a, b] = frontier[Math.floor(Math.random() * frontier.length)];
      const score = nb(a, b).filter(([x, y]) => set.has(key(x, y))).length + Math.random();
      if (score > bestScore) { bestScore = score; best = [a, b]; }
    }
    set.add(key(best[0], best[1]));
  }
  const cells = [...set].map((k) => { const [c, r] = k.split(',').map(Number); return { c, r }; })
    .sort((a, b) => (a.r - b.r) || (a.c - b.c));

  // Tas : sur des cases bien a l'interieur de la forme.
  const pileCells = [];
  const interior = shuffle(cells.filter((q) => nb(q.c, q.r).every(([a, b]) => set.has(key(a, b)))));
  for (const cell of interior) {
    if (pileCells.length >= piles) break;
    if (pileCells.every((q) => Math.abs(q.c - cell.c) >= 2 || Math.abs(q.r - cell.r) >= 2)) pileCells.push(cell);
  }
  const pileOf = {};
  pileCells.forEach((pc, idx) => { pileOf[key(pc.c, pc.r)] = idx; });

  const out = [];
  cells.forEach(({ c, r }) => {
    const idx = pileOf[key(c, r)];
    if (idx !== undefined) {
      for (let q = 0; q < depth; q += 1) out.push({ x: 2 * c, y: 2 * r, l: 0, p: idx, k: q });
    } else {
      out.push({ x: 2 * c, y: 2 * r, l: 0, p: null, k: 0 });
    }
  });

  const foot = pileCells.map((pc) => ({ x: 2 * pc.c, y: 2 * pc.r }));
  const cx = cells.reduce((a, q) => a + 2 * q.c, 0) / cells.length;
  const cy = cells.reduce((a, q) => a + 2 * q.r, 0) / cells.length;
  let prev = out.filter((t) => t.p == null);
  for (let k = 1; k < layers; k += 1) {
    const nk = Math.round((total * FR[k]) / sum);
    const seen = new Set();
    const cand = [];
    prev.forEach((t) => {
      [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].forEach(([dx, dy]) => {
        const x = t.x + dx;
        const y = t.y + dy;
        const kk = `${x},${y}`;
        if (seen.has(kk)) return;
        seen.add(kk);
        const support = prev.filter((u) => Math.abs(u.x - x) < 2 && Math.abs(u.y - y) < 2).length;
        const aligned = prev.some((u) => u.x === x && u.y === y);
        if (aligned) return; // jamais pile sur une carte : toujours decale pour voir dessous
        if (support < 2) return;
        if (foot.some((f) => Math.abs(f.x - x) < 2 && Math.abs(f.y - y) < 2)) return;
        cand.push({ x, y, s: (Math.abs(x - cx) + Math.abs(y - cy)) / 2 + Math.random() * 2.2 });
      });
    });
    cand.sort((a, b) => a.s - b.s);
    const layer = [];
    for (const c of cand) {
      if (layer.length >= nk) break;
      if (layer.some((u) => Math.abs(u.x - c.x) < 2 && Math.abs(u.y - c.y) < 2)) continue;
      layer.push({ x: c.x, y: c.y, l: k, p: null, k: 0 });
    }
    if (!layer.length) break;
    layer.forEach((u) => out.push(u));
    prev = layer;
  }
  if (out.length % 2 === 1) {
    for (let i = out.length - 1; i >= 0; i -= 1) {
      if (out[i].p == null) { out.splice(i, 1); break; }
    }
  }
  const minX = Math.min(...out.map((t) => t.x));
  const minY = Math.min(...out.map((t) => t.y));
  return out.map((t) => ({ ...t, x: t.x - minX, y: t.y - minY }));
}

// Une carte est libre si : elle est dans le bandeau, ou bien elle est le
// dessus de son tas, aucune carte ne la recouvre (meme en partie) et au moins
// un de ses cotes (gauche ou droite) est vide.
function mjIsFree(tiles, alive, i) {
  const t = tiles[i];
  if (t.tray) return true;
  let left = false;
  let right = false;
  for (const j of alive) {
    if (j === i) continue;
    const u = tiles[j];
    if (u.tray) continue;
    if (u.p != null && u.p === t.p && u.k < t.k) return false;
    if (u.l > t.l && Math.abs(u.x - t.x) < 2 && Math.abs(u.y - t.y) < 2) return false;
    if (u.l === t.l && Math.abs(u.y - t.y) < 2) {
      const dx = t.x - u.x;
      if (dx > 0 && dx <= 3) left = true;
      if (dx < 0 && dx >= -3) right = true;
    }
  }
  return !(left && right);
}

// Carte cachee sous une autre carte de son tas.
function mjIsHidden(tiles, alive, i) {
  const t = tiles[i];
  if (t.tray || t.p == null) return false;
  for (const j of alive) {
    if (j !== i && !tiles[j].tray && tiles[j].p === t.p && tiles[j].k < t.k) return true;
  }
  return false;
}

// Distribue les paires en "jouant a l'envers" : on retire deux cartes libres
// au hasard et on leur donne une paire - le plateau est donc toujours soluble.
// Renvoie null si aucune distribution n'est trouvee.
function mjDeal(layout, pairs) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const alive = new Set(layout.map((_, i) => i));
    const order = [];
    let stuck = false;
    while (alive.size > 0) {
      const free = [...alive].filter((i) => mjIsFree(layout, alive, i));
      if (free.length < 2) { stuck = true; break; }
      const i = free.splice(Math.floor(Math.random() * free.length), 1)[0];
      const j = free[Math.floor(Math.random() * free.length)];
      order.push([i, j]);
      alive.delete(i);
      alive.delete(j);
    }
    if (stuck) continue;
    const ps = shuffle(pairs);
    const tiles = layout.map((p) => ({ ...p }));
    order.forEach(([i, j], k) => {
      const pr = ps[k];
      const flip = Math.random() < 0.5;
      tiles[i] = { ...tiles[i], key: pr.key, subj: pr.subj, ...(flip ? pr.a : pr.b) };
      tiles[j] = { ...tiles[j], key: pr.key, subj: pr.subj, ...(flip ? pr.b : pr.a) };
    });
    return tiles;
  }
  return null;
}

function mjHasMove(tiles, removed) {
  const alive = new Set();
  tiles.forEach((_, i) => { if (!removed.has(i)) alive.add(i); });
  const seen = new Set();
  let trayN = 0;
  let freeBoard = false;
  for (const i of alive) {
    if (tiles[i].tray) trayN += 1;
  }
  for (const i of alive) {
    if (!mjIsFree(tiles, alive, i)) continue;
    if (!tiles[i].tray) freeBoard = true;
    if (seen.has(tiles[i].key)) return true;
    seen.add(tiles[i].key);
  }
  // Tant que le bandeau n'est pas plein, on peut toujours y ranger une carte libre.
  return freeBoard && trayN < 3;
}

function mjChooseMode(d) {
  if ((d.plateaux ?? 0) >= 2 && Math.random() < 0.15) return 'mixte';
  const eM = d.eM ?? 0.3;
  const eF = d.eF ?? 0.3;
  if (Math.abs(eM - eF) >= 0.15) {
    const weak = eM > eF ? 'maths' : 'francais';
    const other = weak === 'maths' ? 'francais' : 'maths';
    return Math.random() < 0.67 ? weak : other;
  }
  return d.lastMode === 'maths' ? 'francais' : 'maths';
}

const MJ_RANGS = [
  { min: 0, nom: 'Apprenti', e: '🌱' },
  { min: 5, nom: 'Bronze', e: '🥉' },
  { min: 15, nom: 'Argent', e: '🥈' },
  { min: 30, nom: 'Or', e: '🥇' },
  { min: 50, nom: 'Maître du Mahjong', e: '👑' },
];
function mjRang(plateaux) {
  let rang = MJ_RANGS[0];
  MJ_RANGS.forEach((r) => { if (plateaux >= r.min) rang = r; });
  return rang;
}
const MJ_CADEAUX = ['🦄', '🐉', '🚀', '🏰', '🎨', '🧁', '🦋', '🐬', '🌈', '🎡'];

// Jokers : se gagnent en montant de niveau, en reussissant bien un plateau,
// en changeant de rang, via des cartes "joker" sur le plateau et des bonus
// gratuits a la fin de certains plateaux.
const MJ_JOKERS = [
  { id: 'shuffle', e: '🔀', nom: 'Mélange', voix: 'Je mélange les cartes !' },
  { id: 'loupe', e: '🔍', nom: 'Loupe', voix: 'Touche un tas pour regarder dessous.' },
  { id: 'hint', e: '💡', nom: 'Indice', voix: 'Regarde bien !' },
  { id: 'undo', e: '↩️', nom: 'Retour', voix: 'Je reviens en arrière !' },
  { id: 'wild', e: '🃏', nom: 'Passe-partout', voix: 'Touche une carte libre, elle part avec sa jumelle.' },
];
const MJ_JK_DEFAUT = { undo: 2, hint: 2, shuffle: 1, loupe: 1, wild: 1 };
const MJ_JK_MAX = 5;

async function assurerMiniJeuMahjong() {
  try {
    const { data: existant } = await supabase.from('mini_jeux').select('id').eq('code', 'mahjong_savoirs').maybeSingle();
    if (existant) return existant.id;
    const { data: cree } = await supabase
      .from('mini_jeux')
      .insert({ code: 'mahjong_savoirs', nom: 'Le Mahjong des Savoirs', competence: 'lecture', est_bonus: false })
      .select('id')
      .maybeSingle();
    return cree?.id ?? null;
  } catch (e) {
    return null; // non bloquant : le jeu reste jouable en local si l'enregistrement echoue
  }
}

function MahjongSavoirsScreen({ route, navigation }) {
  const { profil } = route.params;
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const memosConfig = useRef(null);
  useEffect(() => { fetchMemosConfig(profil.famille_id).then((cfg) => { memosConfig.current = cfg; }); }, []);
  useEffect(() => { stopBgMusic(); }, []);

  const baseRung = Math.max(1, Math.min(MAX_CONTENT_RUNG, rungFromGradeAndPalier(profil.niveau_defaut, 1)));
  const [miniJeuId, setMiniJeuId] = useState(null);
  const [rung, setRung] = useState(baseRung);
  const toastNiveau = useNiveauSuperieurDetector(rung, miniJeuId, profil.id);
  const [details, setDetails] = useState(null);
  const detailsRef = useRef(null);
  const [jk, setJk] = useState(MJ_JK_DEFAUT);
  const [mode, setMode] = useState('maths');
  const [tiles, setTiles] = useState(null);
  const [removed, setRemoved] = useState(() => new Set());
  const [selected, setSelected] = useState(null);
  const [wrongPair, setWrongPair] = useState(null);
  const [hint, setHint] = useState(null);
  const [armed, setArmed] = useState(null);
  const [flipped, setFlipped] = useState(() => new Set());
  const [dragIdx, setDragIdx] = useState(null);
  const [fingerOnBoard, setFingerOnBoard] = useState(false);
  const dragRef = useRef(null);
  const dragStart = useRef(null);
  const dragXY = useRef(new Animated.ValueXY()).current;
  const flippedRef = useRef(new Set());
  const [peek, setPeek] = useState(null);
  const [msg, setMsg] = useState(null);
  const [result, setResult] = useState(null);
  const [sessionDone, setSessionDone] = useState(false);
  const [sessionSummary, setSessionSummary] = useState(null);

  const tilesRef = useRef(null);
  const removedRef = useRef(new Set());
  const selectedRef = useRef(null);
  const histRef = useRef([]);
  const armedRef = useRef(null);
  const lockedRef = useRef(false);
  const finishedRef = useRef(false);
  const modeRef = useRef('maths');
  const errBy = useRef({ maths: 0, francais: 0 });
  const bonusRef = useRef(0);
  const jokersUsedRef = useRef(0);
  const startedAt = useRef(Date.now());
  const miniJeuIdRef = useRef(null);
  const rungRef = useRef(baseRung);
  const msgTimer = useRef(null);

  function showMsg(m) {
    setMsg(m);
    if (msgTimer.current) clearTimeout(msgTimer.current);
    msgTimer.current = setTimeout(() => setMsg(null), 3200);
  }

  function setArmedBoth(v) {
    armedRef.current = v;
    setArmed(v);
  }

  const startBoard = useCallback((d) => {
    const m = mjChooseMode(d);
    const r = m === 'maths' ? d.rM : m === 'francais' ? d.rF : Math.round((d.rM + d.rF) / 2);
    const prof = mjProfile(r);
    const pairsFor = (n) => {
      if (m === 'maths') return mjBuildPairs('maths', d.rM, n);
      if (m === 'francais') return mjBuildPairs('francais', d.rF, n);
      const nm = Math.ceil(n / 2);
      return [...mjBuildPairs('maths', d.rM, nm), ...mjBuildPairs('francais', d.rF, n - nm)];
    };
    const tryDeal = (profile) => {
      for (let q = 0; q < 14; q += 1) {
        let layout = mjBuildLayout(profile);
        const pairs = pairsFor(layout.length / 2);
        // Securite : si le niveau n'a pas assez de variantes, on retire des cartes du dessus.
        if (pairs.length * 2 < layout.length) layout = layout.slice(0, pairs.length * 2);
        const dealt = mjDeal(layout, pairs.slice(0, layout.length / 2));
        if (dealt) return dealt;
      }
      return null;
    };
    let dealt = tryDeal(prof);
    if (!dealt) dealt = tryDeal({ ...prof, piles: 0 });
    if (!dealt) dealt = tryDeal({ cols: 4, rows: 3, layers: 1, total: 12, piles: 0, depth: 0 });

    // Cartes bonus : "x2" (2 etoiles en plus) et "joker" (un joker offert).
    const nTags = Math.max(2, Math.round(dealt.length / 18));
    shuffle(dealt.map((_, i) => i)).slice(0, nTags).forEach((i, q) => {
      dealt[i] = { ...dealt[i], tag: q % 2 === 0 ? 'x2' : 'joker' };
    });

    tilesRef.current = dealt;
    removedRef.current = new Set();
    selectedRef.current = null;
    histRef.current = [];
    lockedRef.current = false;
    finishedRef.current = false;
    modeRef.current = m;
    errBy.current = { maths: 0, francais: 0 };
    bonusRef.current = 0;
    jokersUsedRef.current = 0;
    startedAt.current = Date.now();
    armedRef.current = null;
    setArmed(null);
    flippedRef.current = new Set();
    setFlipped(new Set());
    setPeek(null);
    setMode(m);
    setTiles(dealt);
    setRemoved(new Set());
    setSelected(null);
    setWrongPair(null);
    setHint(null);
    const intro = m === 'maths' ? 'Un plateau de maths !' : m === 'francais' ? 'Un plateau de français !' : 'Un plateau surprise !';
    const premier = (d.plateaux ?? 0) < 1;
    speakSmart(`${intro} Touche une carte libre : elle va dans le bandeau du haut. Touche sa jumelle pour les retirer.${premier ? ' Attention, trois cartes au maximum dans le bandeau !' : ''}`);
    if (premier) showMsg('Une carte touchée va dans le bandeau. Sa jumelle la fait partir ! (3 maximum)');
  }, []);

  useEffect(() => {
    (async () => {
      const jeuId = await assurerMiniJeuMahjong();
      miniJeuIdRef.current = jeuId;
      setMiniJeuId(jeuId);
      let prog = null;
      if (jeuId) {
        try {
          const { data } = await supabase
            .from('progression')
            .select('palier_actuel, details')
            .eq('profil_id', profil.id)
            .eq('mini_jeu_id', jeuId)
            .maybeSingle();
          prog = data;
        } catch (e) {
          prog = null;
        }
      }
      const saved = prog?.details ?? {};
      const start = prog?.palier_actuel ? Math.min(MAX_CONTENT_RUNG, prog.palier_actuel) : baseRung;
      const d = {
        rM: saved.rM ?? start,
        rF: saved.rF ?? start,
        nM: saved.nM ?? 0,
        nF: saved.nF ?? 0,
        eM: saved.eM ?? null,
        eF: saved.eF ?? null,
        plateaux: saved.plateaux ?? 0,
        etoiles: saved.etoiles ?? 0,
        cadeaux: saved.cadeaux ?? [],
        lastMode: saved.lastMode ?? null,
        lastDay: saved.lastDay ?? null,
        jk: { ...MJ_JK_DEFAUT, ...(saved.jk ?? {}) },
      };
      detailsRef.current = d;
      setDetails(d);
      setJk(d.jk);
      setRung(start);
      rungRef.current = start;
      startBoard(d);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profil.id]);

  function aliveSetOf() {
    const t = tilesRef.current;
    const rem = removedRef.current;
    const s = new Set();
    t.forEach((_, k) => { if (!rem.has(k)) s.add(k); });
    return s;
  }

  async function finishPlateau(lost = false) {
    if (finishedRef.current) return;
    finishedRef.current = true;
    const t = tilesRef.current;
    const d = { ...detailsRef.current };
    d.lastMode = modeRef.current;

    if (lost) {
      // Plateau perdu : ni etoiles, ni changement de niveau. On garde juste l'etat des jokers.
      if (miniJeuIdRef.current) {
        try {
          await supabase.from('progression').upsert(
            {
              profil_id: profil.id,
              mini_jeu_id: miniJeuIdRef.current,
              palier_actuel: rungRef.current,
              details: d,
              temps_reference_secondes: null,
              echecs_consecutifs: 0,
            },
            { onConflict: 'profil_id,mini_jeu_id' }
          );
        } catch (e) {
          // Non bloquant.
        }
      }
      detailsRef.current = d;
      setDetails(d);
      setJk(d.jk);
      setSessionSummary(null);
      setResult({ lost: true, newRungDisp: rungRef.current });
      speakSmart('Oh non, ce plateau est perdu ! Ce n’est pas grave, on en recommence un autre. Tu vas y arriver !');
      return;
    }

    const pBy = { maths: 0, francais: 0 };
    t.forEach((x) => { pBy[x.subj] += 0.5; });
    const nPairs = t.length / 2;
    const ups = [];
    const downs = [];
    ['maths', 'francais'].forEach((s) => {
      if (!pBy[s]) return;
      const rate = errBy.current[s] / pBy[s];
      const kR = s === 'maths' ? 'rM' : 'rF';
      const kN = s === 'maths' ? 'nM' : 'nF';
      const kE = s === 'maths' ? 'eM' : 'eF';
      const n = d[kN] ?? 0;
      let nr = d[kR];
      if (rate <= 0.2) {
        nr = Math.min(MAX_CONTENT_RUNG, nr + (rate === 0 && n < 3 ? 2 : 1));
        if (nr > d[kR]) ups.push(s);
      } else if (rate >= 0.75) {
        nr = Math.max(1, nr - 1);
        if (nr < d[kR]) downs.push(s);
      }
      d[kR] = nr;
      d[kN] = n + 1;
      d[kE] = Math.round(((d[kE] ?? 0.3) * 0.6 + Math.min(1, rate) * 0.4) * 100) / 100;
    });
    const errTotal = errBy.current.maths + errBy.current.francais;
    const ratio = errTotal / nPairs;
    let stars = ratio <= 0.1 ? 3 : ratio <= 0.4 ? 2 : 1;
    if (jokersUsedRef.current >= 3) stars = Math.min(stars, 2);
    const bonus = bonusRef.current;
    const prevRang = mjRang(d.plateaux ?? 0);
    d.plateaux = (d.plateaux ?? 0) + 1;
    d.etoiles = (d.etoiles ?? 0) + stars + bonus;
    const rang = mjRang(d.plateaux);
    let gift = null;
    if (d.plateaux % 5 === 0) {
      gift = MJ_CADEAUX[(d.plateaux / 5 - 1) % MJ_CADEAUX.length];
      d.cadeaux = [...(d.cadeaux ?? []), gift].slice(-30);
    }

    // Jokers gagnes
    const jkNew = { ...MJ_JK_DEFAUT, ...(d.jk ?? {}) };
    const gains = [];
    const gain = (n) => {
      for (let q = 0; q < n; q += 1) {
        const open = MJ_JOKERS.filter((j) => jkNew[j.id] < MJ_JK_MAX);
        if (!open.length) return;
        const j = open[Math.floor(Math.random() * open.length)];
        jkNew[j.id] += 1;
        gains.push(j.e);
      }
    };
    ups.forEach(() => gain(1));
    if (stars === 3) gain(1);
    if (rang.min > prevRang.min) gain(2);
    if (gift) gain(2);
    if (d.plateaux % 3 === 0) gain(1);
    const today = new Date().toISOString().slice(0, 10);
    if (d.lastDay !== today) { gain(1); d.lastDay = today; }
    d.jk = jkNew;

    const newRungDisp = Math.max(1, Math.min(MAX_CONTENT_RUNG, Math.round((d.rM + d.rF) / 2)));
    const direction = ups.length ? 'up' : downs.length ? 'down' : 'same';
    const raison = ups.length ? 'parfait_rapide' : downs.length ? 'erreurs_beaucoup' : 'encore_un_effort';

    let summary = null;
    if (miniJeuIdRef.current) {
      try {
        summary = await completeSession({
          profil,
          miniJeuId: miniJeuIdRef.current,
          currentRung: rungRef.current,
          erreursTotal: Math.round(errTotal),
          dureeSecondes: Math.round((Date.now() - startedAt.current) / 1000),
          totalRounds: nPairs,
          startedAt: startedAt.current,
          maxRung: MAX_CONTENT_RUNG,
          precomputedRung: { newRung: newRungDisp, direction, raison, details: d },
        });
      } catch (e) {
        summary = null;
      }
    }
    detailsRef.current = d;
    setDetails(d);
    setJk(d.jk);
    const prochain = MJ_RANGS.find((x) => x.min > d.plateaux);
    setSessionSummary(summary);
    setResult({ stars, bonus, rang, gift, gains, ups, downs, prochain, plateaux: d.plateaux, newRungDisp });
    maybePlayMemo(memosConfig.current, 'bonne_reponse');
    const etoilesTxt = stars === 1 ? 'une étoile' : `${stars} étoiles`;
    speakSmart(`Bravo ! Tu as trouvé toutes les paires, tu gagnes ${etoilesTxt} !${gains.length ? ' Et tu gagnes des jokers !' : ''}${gift ? ' Et un cadeau !' : ''}`);
  }

  // Melange les cartes restantes du plateau (les cartes du bandeau restent).
  function reshuffleRemaining() {
    const t = tilesRef.current;
    const rem = removedRef.current;
    const board = [];
    let trayCount = 0;
    t.forEach((x, i) => {
      if (rem.has(i)) return;
      if (x.tray) trayCount += 1;
      else board.push(i);
    });
    if (trayCount === 0) {
      const groups = {};
      board.forEach((i) => { (groups[t[i].key] = groups[t[i].key] || []).push(i); });
      const pairs = [];
      Object.keys(groups).forEach((key) => {
        const g = groups[key];
        for (let q = 0; q + 1 < g.length; q += 2) {
          const a = t[g[q]];
          const b = t[g[q + 1]];
          mjIdCounter += 1;
          pairs.push({ id: `p${mjIdCounter}`, key, subj: a.subj, a: { t: a.t, v: a.v, tag: a.tag }, b: { t: b.t, v: b.v, tag: b.tag } });
        }
      });
      const positions = board.map((i) => ({ x: t[i].x, y: t[i].y, l: t[i].l, p: t[i].p, k: t[i].k }));
      if (pairs.length * 2 !== positions.length) return false;
      const dealt = mjDeal(positions, pairs);
      if (!dealt) return false;
      const next = t.slice();
      board.forEach((i, k) => { next[i] = dealt[k]; });
      tilesRef.current = next;
      setTiles(next);
      return true;
    }
    // Des cartes sont dans le bandeau : on redistribue au hasard et on garde un tirage qui laisse un coup.
    for (let attempt = 0; attempt < 80; attempt += 1) {
      const contents = shuffle(board.map((i) => ({ t: t[i].t, v: t[i].v, key: t[i].key, subj: t[i].subj, tag: t[i].tag })));
      const next = t.slice();
      board.forEach((i, k) => { next[i] = { ...t[i], ...contents[k] }; });
      if (mjHasMove(next, rem)) {
        tilesRef.current = next;
        setTiles(next);
        return true;
      }
    }
    return false;
  }

  function afterRemoval(nextRem) {
    const t = tilesRef.current;
    if (nextRem.size >= t.length) {
      lockedRef.current = true;
      setTimeout(() => finishPlateau(false), 500);
      return;
    }
    if (!mjHasMove(t, nextRem)) {
      if (reshuffleRemaining()) {
        speakSmart('Plus de coup possible, je mélange les cartes !');
        showMsg('🔀 Plus de coup possible : les cartes sont mélangées !');
      } else {
        lockedRef.current = true;
        speakSmart('Plus aucun coup possible !');
        setTimeout(() => finishPlateau(true), 700);
      }
    }
  }

  // Recompenses des cartes bonus : x2 = 2 etoiles en plus, joker = un joker offert.
  function claimTags(i, j) {
    const t = tilesRef.current.slice();
    let changed = false;
    [i, j].forEach((q) => {
      const tag = t[q].tag;
      if (!tag) return;
      t[q] = { ...t[q], tag: null };
      changed = true;
      if (tag === 'x2') {
        bonusRef.current += 2;
        showMsg('⭐⭐ Carte x2 : 2 étoiles bonus !');
        speakSmart('Deux étoiles bonus !');
      } else if (tag === 'joker') {
        const d = detailsRef.current;
        const open = MJ_JOKERS.filter((jj) => (d.jk[jj.id] ?? 0) < MJ_JK_MAX);
        if (open.length) {
          const jj = open[Math.floor(Math.random() * open.length)];
          d.jk = { ...d.jk, [jj.id]: (d.jk[jj.id] ?? 0) + 1 };
          setJk(d.jk);
          showMsg(`🃏 Joker gagné : ${jj.e}`);
          speakSmart('Tu gagnes un joker !');
        }
      }
    });
    if (changed) {
      tilesRef.current = t;
      setTiles(t);
    }
  }

  function removePair(i, j) {
    const nextRem = new Set(removedRef.current);
    nextRem.add(i);
    nextRem.add(j);
    removedRef.current = nextRem;
    histRef.current.push([i, j]);
    selectedRef.current = null;
    setRemoved(nextRem);
    setSelected(null);
    claimTags(i, j);
    afterRemoval(nextRem);
  }

  function spend(type) {
    const d = detailsRef.current;
    d.jk = { ...d.jk, [type]: Math.max(0, (d.jk[type] ?? 0) - 1) };
    jokersUsedRef.current += 1;
    setJk(d.jk);
  }

  // Glisser une carte libre (appui long puis mouvement) : on voit dessous ;
  // au relacher elle revient a sa place, sans rien declencher.
  function startDrag(i, e) {
    if (finishedRef.current || lockedRef.current || !tilesRef.current) return;
    const t = tilesRef.current;
    const alive = aliveSetOf();
    if (t[i].tray || mjIsHidden(t, alive, i) || !mjIsFree(t, alive, i)) return;
    dragRef.current = i;
    dragStart.current = e && e.nativeEvent ? { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY } : null;
    dragXY.setValue({ x: 0, y: 0 });
    setDragIdx(i);
  }
  function moveDrag(e) {
    if (dragRef.current == null) return;
    const n = e.nativeEvent;
    if (!dragStart.current) dragStart.current = { x: n.pageX, y: n.pageY };
    dragXY.setValue({ x: n.pageX - dragStart.current.x, y: n.pageY - dragStart.current.y });
  }
  function endDrag() {
    if (dragRef.current == null) return;
    dragRef.current = null;
    dragStart.current = null;
    Animated.spring(dragXY, { toValue: { x: 0, y: 0 }, useNativeDriver: false, friction: 7 }).start(() => setDragIdx(null));
  }

  function onTapTile(i) {
    if (finishedRef.current || lockedRef.current || !tilesRef.current) return;
    const t = tilesRef.current;
    const rem = removedRef.current;
    if (rem.has(i)) return;
    const alive = aliveSetOf();
    if (mjIsHidden(t, alive, i)) return;
    setHint(null);
    const tile = t[i];

    // Joker loupe : regarder sous le dessus d'un tas.
    if (armedRef.current === 'loupe') {
      if (tile.p == null || tile.tray) { showMsg('Touche un tas de cartes !'); return; }
      const below = [...alive].filter((j) => t[j].p === tile.p && j !== i && !t[j].tray);
      setArmedBoth(null);
      if (!below.length) { showMsg('Ce tas n’a plus de carte cachée.'); return; }
      spend('loupe');
      setPeek({ p: tile.p });
      setTimeout(() => setPeek(null), 4000);
      const nextIdx = below.sort((a, b) => t[a].k - t[b].k)[0];
      if (t[nextIdx].v) speakSmart(t[nextIdx].v);
      return;
    }

    if (!mjIsFree(t, alive, i)) return;

    // Joker passe-partout : la carte part avec sa jumelle, meme cachee ou bloquee.
    if (armedRef.current === 'wild') {
      const cands = [...alive].filter((j) => j !== i && t[j].key === tile.key);
      if (!cands.length) { setArmedBoth(null); return; }
      const j = cands.find((q) => mjIsFree(t, alive, q)) ?? cands[0];
      setArmedBoth(null);
      spend('wild');
      errBy.current[tile.subj] += 0.25;
      if (tile.v) speakSmart(tile.v);
      removePair(i, j);
      return;
    }

    if (tile.tray) {
      if (tile.v) speakSmart(tile.v);
      showMsg('Cette carte attend sa jumelle !');
      return;
    }
    // Carte d'un tas : face cachee. Un toucher la retourne, un second la range.
    if (tile.p != null && !flippedRef.current.has(i)) {
      const nf = new Set(flippedRef.current);
      nf.add(i);
      flippedRef.current = nf;
      setFlipped(nf);
      if (tile.v) speakSmart(tile.v);
      return;
    }
    if (tile.v) speakSmart(tile.v);
    // Sa jumelle est deja dans le bandeau : la paire part.
    const mate = [...alive].find((j) => j !== i && t[j].tray && t[j].key === tile.key);
    if (mate != null) {
      removePair(i, mate);
      return;
    }
    const trayCount = [...alive].filter((j) => t[j].tray).length;
    const doStash = () => {
      // Ranger une carte dont la jumelle n'est pas libre compte pour un petit essai.
      const twinFree = [...alive].some((j) => j !== i && !t[j].tray && t[j].key === tile.key && mjIsFree(t, alive, j));
      if (!twinFree) errBy.current[tile.subj] += 0.25;
      const nt = tilesRef.current.slice();
      nt[i] = { ...nt[i], tray: true };
      tilesRef.current = nt;
      setTiles(nt);
      histRef.current.push({ stash: i });
      if (trayCount + 1 >= 4) {
        lockedRef.current = true;
        speakSmart('Le bandeau est plein !');
        setTimeout(() => finishPlateau(true), 700);
        return;
      }
      if (trayCount + 1 === 3) {
        speakSmart('Attention, il ne reste plus qu’une place !');
        showMsg('⚠️ Dernière place du bandeau !');
      }
      afterRemoval(removedRef.current);
    };
    if (trayCount >= 3) {
      Alert.alert(
        'Dernière place !',
        'Cette carte ne va avec aucune carte du bandeau : si tu la ranges, tu perds le plateau. Tu veux continuer ?',
        [{ text: 'Non', style: 'cancel' }, { text: 'Oui', onPress: doStash }]
      );
    } else {
      doStash();
    }
  }

  function onTapTray() {
    showMsg('Touche une carte libre : elle va dans le bandeau. Sa jumelle la fera partir.');
  }

  function useJoker(type) {
    if (finishedRef.current || lockedRef.current || !tilesRef.current) return;
    const d = detailsRef.current;
    const def = MJ_JOKERS.find((j) => j.id === type);
    if (!((d.jk[type] ?? 0) > 0)) {
      showMsg('Plus de joker ! Tu en gagnes en réussissant des plateaux.');
      return;
    }
    if (type === 'undo') {
      const h = histRef.current;
      if (!h.length) { showMsg('Rien à annuler.'); return; }
      const last = h.pop();
      if (Array.isArray(last)) {
        const nr = new Set(removedRef.current);
        nr.delete(last[0]);
        nr.delete(last[1]);
        removedRef.current = nr;
        setRemoved(nr);
      } else {
        const nt = tilesRef.current.slice();
        nt[last.stash] = { ...nt[last.stash], tray: false };
        tilesRef.current = nt;
        setTiles(nt);
      }
      selectedRef.current = null;
      setSelected(null);
      spend('undo');
      speakSmart(def.voix);
      return;
    }
    if (type === 'shuffle') {
      if (reshuffleRemaining()) {
        selectedRef.current = null;
        setSelected(null);
        histRef.current = [];
        spend('shuffle');
        speakSmart(def.voix);
      } else {
        showMsg('Impossible de mélanger maintenant.');
      }
      return;
    }
    if (type === 'hint') {
      const t = tilesRef.current;
      const alive = aliveSetOf();
      const sel = selectedRef.current;
      let pair = null;
      if (sel != null) {
        const cands = [...alive].filter((j) => j !== sel && t[j].key === t[sel].key && !mjIsHidden(t, alive, j));
        if (!cands.length) { showMsg('Sa jumelle est cachée dans un tas !'); return; }
        const j = cands.find((q) => mjIsFree(t, alive, q)) ?? cands[0];
        pair = [sel, j];
      } else {
        const seen = {};
        for (const i of alive) {
          if (!mjIsFree(t, alive, i)) continue;
          if (seen[t[i].key] != null) { pair = [seen[t[i].key], i]; break; }
          seen[t[i].key] = i;
        }
      }
      if (!pair) { showMsg('Pas de paire libre pour le moment.'); return; }
      errBy.current[t[pair[0]].subj] += 0.25;
      spend('hint');
      setHint(pair);
      setTimeout(() => setHint(null), 3000);
      speakSmart(def.voix);
      return;
    }
    // loupe / passe-partout : on arme le joker, le prochain toucher l'utilise.
    if (armedRef.current === type) {
      setArmedBoth(null);
      return;
    }
    setArmedBoth(type);
    showMsg(def.voix);
    speakSmart(def.voix);
  }

  function proceed() {
    setResult(null);
    setSessionDone(false);
    const d = detailsRef.current;
    rungRef.current = result?.newRungDisp ?? rungRef.current;
    setRung(rungRef.current);
    startBoard(d);
  }

  function onNext() {
    const s = sessionSummary;
    if (!result?.lost && s && (s.reward || s.rankChanged || s.bonusZone?.unlocked)) {
      setSessionDone(true);
      return;
    }
    proceed();
  }

  if (sessionDone) {
    return (
      <SessionEndScreen
        profil={profil}
        summary={sessionSummary}
        navigation={navigation}
        onContinue={proceed}
      />
    );
  }

  if (!tiles || !details) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.mossDeep} />
      </View>
    );
  }

  // Geometrie : positions en demi-cartes (les cartes du bandeau ne comptent pas).
  const onBoard = tiles.filter((x) => !x.tray);
  const maxXu = Math.max(...onBoard.map((x) => x.x), 0) + 2;
  const maxYu = Math.max(...onBoard.map((x) => x.y), 0) + 2;
  const maxL = Math.max(...onBoard.map((x) => x.l), 0);
  const colsF = maxXu / 2;
  const rowsF = maxYu / 2;
  // Le plateau doit tenir a l'ecran (sans defilement) pour que le glisser ne fasse pas defiler la page.
  const twW = Math.floor((screenWidth - 24 - maxL * 3) / colsF);
  const twH = Math.floor((screenHeight - 360 - maxL * 3) / (rowsF * 1.2));
  const tw = Math.max(28, Math.min(48, twW, twH));
  const th = Math.round(tw * 1.2);
  const boardW = Math.round(colsF * tw) + maxL * 3 + 6;
  const boardH = Math.round(rowsF * th) + maxL * 3 + 8;
  const aliveSet = new Set();
  tiles.forEach((_, k) => { if (!removed.has(k)) aliveSet.add(k); });
  const visible = [...aliveSet].filter((i) => !tiles[i].tray && !mjIsHidden(tiles, aliveSet, i))
    .sort((a, b) => (tiles[a].l - tiles[b].l) || (tiles[a].y - tiles[b].y) || (tiles[a].x - tiles[b].x));
  const trayIdx = [...aliveSet].filter((i) => tiles[i].tray);
  const pileCount = {};
  aliveSet.forEach((i) => { if (!tiles[i].tray && tiles[i].p != null) pileCount[tiles[i].p] = (pileCount[tiles[i].p] ?? 0) + 1; });
  const posLeft = (x) => 3 + (x * tw) / 2;
  const posTop = (y, l) => 3 + maxL * 3 + (y * th) / 2 - l * 3;
  const rang = mjRang(details.plateaux ?? 0);
  const modeLabel = mode === 'maths' ? '🔢 Maths' : mode === 'francais' ? '🔤 Français' : '🎲 Surprise';

  const renderFace = (i, w, h, extra) => {
    const x = tiles[i];
    const free = mjIsFree(tiles, aliveSet, i);
    if (!x.tray && x.p != null && !flipped.has(i)) {
      return (
        <Pressable
          key={i}
          onPress={() => onTapTile(i)}
          onLongPress={(e) => startDrag(i, e)}
          delayLongPress={220}
          style={[{ width: w, height: h, borderRadius: 7, backgroundColor: '#388E3C', borderWidth: 2, borderColor: free ? '#E65100' : '#1B5E20', alignItems: 'center', justifyContent: 'center' }, extra]}
        >
          <Text style={{ fontSize: w * 0.45 }}>🍀</Text>
        </Pressable>
      );
    }
    const isSel = selected === i;
    const isWrong = wrongPair != null && wrongPair.includes(i);
    const isHint = hint != null && hint.includes(i);
    const base = x.subj === 'maths' ? '#FFE9A8' : '#C9E4FB';
    const rim = x.subj === 'maths' ? '#E0A100' : '#1E7BD6';
    const len = x.t.length;
    const fs = len <= 3 ? w * 0.48 : len <= 6 ? w * 0.28 : len <= 10 ? w * 0.2 : w * 0.15;
    return (
      <Pressable
        key={i}
        onPress={() => onTapTile(i)}
        onLongPress={(e) => startDrag(i, e)}
        delayLongPress={220}
        style={[{
          width: w,
          height: h,
          borderRadius: 7,
          backgroundColor: isWrong ? '#FFCDD2' : free ? base : '#D7CCC8',
          borderWidth: 2,
          borderColor: isWrong ? '#D32F2F' : isSel ? '#E65100' : isHint ? '#FBC02D' : rim,
          opacity: free ? 1 : 0.7,
          alignItems: 'center',
          justifyContent: 'center',
          padding: 1,
        }, extra]}
      >
        <Text numberOfLines={4} adjustsFontSizeToFit minimumFontScale={0.4} style={{ fontSize: fs, fontWeight: '800', color: colors.ink, textAlign: 'center' }}>
          {x.t}
        </Text>
        {x.tag != null && (
          <View style={{ position: 'absolute', top: -5, right: -5, backgroundColor: x.tag === 'x2' ? '#D32F2F' : '#6A1B9A', borderRadius: 6, paddingHorizontal: 3, minWidth: 18, alignItems: 'center' }}>
            <Text style={{ color: '#FFF', fontSize: 10, fontWeight: '900' }}>{x.tag === 'x2' ? 'x2' : '🃏'}</Text>
          </View>
        )}
      </Pressable>
    );
  };

  return (
    <ScrollView scrollEnabled={dragIdx == null && !fingerOnBoard} contentContainerStyle={[styles.gameScreenScroll, { backgroundColor: themeBgForGame('mahjong_savoirs'), paddingTop: 6, paddingBottom: 24, paddingHorizontal: 6 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, marginBottom: 2 }}>
        <Pressable onPress={() => navigation.goBack()}>
          <Text style={styles.back}>‹</Text>
        </Pressable>
        <Text style={{ fontSize: 15, fontWeight: '800', color: colors.ink, marginLeft: 6, flex: 1 }}>🀄 Le Mahjong des Savoirs</Text>
      </View>

      <Text style={{ textAlign: 'center', color: colors.ink, fontWeight: '700' }}>
        ⭐ {details.etoiles ?? 0}  ·  {rang.e} {rang.nom}  ·  {modeLabel}
      </Text>
      {(details.cadeaux ?? []).length > 0 && (
        <Text style={{ textAlign: 'center', fontSize: 16, marginTop: 1 }}>{(details.cadeaux ?? []).slice(-8).join(' ')}</Text>
      )}

      <NiveauBadge rung={rung} />
      {toastNiveau != null && <NiveauSuperieurToast rung={toastNiveau} />}

      <View style={{ minHeight: 20, justifyContent: 'center' }}>
        {msg != null && <Text style={{ textAlign: 'center', color: colors.ink, fontWeight: '700', fontSize: 13 }}>{msg}</Text>}
      </View>

      {/* Bandeau : 4 cases, 3 cartes maximum en reserve */}
      <Pressable
        onPress={onTapTray}
        style={{ alignSelf: 'center', flexDirection: 'row', gap: 6, backgroundColor: '#5D4037', borderRadius: 12, borderWidth: 3, borderColor: '#8D6E63', padding: 6, marginBottom: 6 }}
      >
        {[0, 1, 2, 3].map((slot) => {
          const i = trayIdx[slot];
          return (
            <View
              key={slot}
              style={{ width: tw + 4, height: th + 4, borderRadius: 8, backgroundColor: slot === 3 ? '#4E1F1F' : '#3E2723', alignItems: 'center', justifyContent: 'center' }}
            >
              {i != null ? renderFace(i, tw, th, null) : slot === 3 ? <Text style={{ color: '#EF9A9A', fontSize: 16 }}>⚠️</Text> : null}
            </View>
          );
        })}
      </Pressable>

      <View
        onTouchStart={() => setFingerOnBoard(true)}
        onTouchMove={moveDrag}
        onTouchEnd={() => { setFingerOnBoard(false); endDrag(); }}
        onTouchCancel={() => { setFingerOnBoard(false); endDrag(); }}
        style={{ width: boardW, height: boardH, alignSelf: 'center' }}
      >
        {visible.filter((i) => tiles[i].p != null && pileCount[tiles[i].p] > 1).map((i) => {
          const x = tiles[i];
          const n = Math.min(3, pileCount[x.p] - 1);
          const peeking = peek != null && peek.p === x.p;
          const below = [...aliveSet].filter((j) => !tiles[j].tray && tiles[j].p === x.p && j !== i).sort((a, b) => tiles[a].k - tiles[b].k)[0];
          const out = [];
          for (let q = n; q >= 1; q -= 1) {
            out.push(
              <View
                key={`b${i}-${q}`}
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  left: posLeft(x.x) + q * 3,
                  top: posTop(x.y, x.l) - q * 3,
                  width: tw,
                  height: th,
                  borderRadius: 7,
                  backgroundColor: '#388E3C',
                  borderWidth: 2,
                  borderColor: '#1B5E20',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {q === 1 && (
                  <Text numberOfLines={3} adjustsFontSizeToFit minimumFontScale={0.4} style={{ fontSize: peeking ? tw * 0.3 : tw * 0.4, fontWeight: '800', color: '#FFF', textAlign: 'center' }}>
                    {peeking && below != null ? tiles[below].t : '🍀'}
                  </Text>
                )}
              </View>
            );
          }
          return out;
        })}
        {visible.map((i) => {
          const x = tiles[i];
          const count = x.p != null ? pileCount[x.p] : 0;
          const dragging = dragIdx === i;
          return (
            <Animated.View
              key={`w${i}`}
              pointerEvents="box-none"
              style={[
                { position: 'absolute', left: posLeft(x.x) + x.l * 2, top: posTop(x.y, x.l), width: tw, height: th, elevation: 2 + x.l * 3 },
                dragging ? { zIndex: 999, elevation: 60, opacity: 0.88, transform: dragXY.getTranslateTransform() } : null,
              ]}
            >
              {renderFace(i, tw, th, null)}
              {count > 1 && (
                <View pointerEvents="none" style={{ position: 'absolute', top: -7, left: -7, backgroundColor: '#F57C00', borderRadius: 9, minWidth: 18, height: 18, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: '#FFF', fontSize: 11, fontWeight: '900' }}>{count}</Text>
                </View>
              )}
            </Animated.View>
          );
        })}
      </View>

      {/* Jokers en bas, en gros boutons ronds */}
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 10, marginTop: 12 }}>
        {MJ_JOKERS.map((j) => {
          const n = jk[j.id] ?? 0;
          const on = armed === j.id;
          return (
            <View key={j.id} style={{ alignItems: 'center' }}>
              <Pressable
                onPress={() => useJoker(j.id)}
                style={{
                  width: 54,
                  height: 54,
                  borderRadius: 27,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderWidth: 3,
                  borderColor: on ? '#FFEB3B' : '#E0A33B',
                  backgroundColor: on ? '#B26A1F' : '#8D5A2B',
                  opacity: n > 0 ? 1 : 0.6,
                }}
              >
                <Text style={{ fontSize: 24 }}>{j.e}</Text>
                <View style={{ position: 'absolute', top: -6, right: -6, backgroundColor: n > 0 ? '#C62828' : '#2E7D32', borderRadius: 10, minWidth: 20, height: 20, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: '#FFF', fontSize: 12, fontWeight: '900' }}>{n > 0 ? n : '+'}</Text>
                </View>
              </Pressable>
              <Text style={{ fontSize: 10, fontWeight: '800', color: colors.ink, marginTop: 2 }}>{j.nom}</Text>
            </View>
          );
        })}
      </View>

      <Modal visible={result != null} animationType="fade" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            {result && result.lost && (
              <>
                <Text style={styles.modalTitle}>😢 Plateau perdu</Text>
                <Text style={{ textAlign: 'center', color: colors.ink, marginTop: 8 }}>
                  Ce n’est pas grave, tu gardes ton niveau et tes jokers. On en recommence un autre !
                </Text>
                <Pressable style={[styles.button, { marginTop: 16 }]} onPress={onNext}>
                  <Text style={styles.buttonText}>Un autre plateau ▶</Text>
                </Pressable>
              </>
            )}
            {result && !result.lost && (
              <>
                <Text style={styles.modalTitle}>🎉 Plateau réussi !</Text>
                <Text style={{ textAlign: 'center', fontSize: 40, marginVertical: 6 }}>
                  {'⭐'.repeat(result.stars)}{'☆'.repeat(3 - result.stars)}
                </Text>
                {result.bonus > 0 && (
                  <Text style={{ textAlign: 'center', color: colors.mossDeep, fontWeight: '800' }}>+ {result.bonus} étoiles bonus ⭐</Text>
                )}
                <Text style={{ textAlign: 'center', fontSize: 16, color: colors.ink, fontWeight: '700', marginTop: 4 }}>
                  {result.rang.e} {result.rang.nom}  ·  {result.plateaux} plateau{result.plateaux > 1 ? 'x' : ''}
                </Text>
                {result.prochain && (
                  <Text style={{ textAlign: 'center', color: colors.ink, marginTop: 2 }}>
                    Encore {result.prochain.min - result.plateaux} pour devenir {result.prochain.nom} {result.prochain.e}
                  </Text>
                )}
                {result.ups.length > 0 && (
                  <Text style={{ textAlign: 'center', color: colors.mossDeep, fontWeight: '800', marginTop: 8 }}>
                    📈 Tu montes de niveau en {result.ups.map((s) => (s === 'maths' ? 'maths' : 'français')).join(' et ')} !
                  </Text>
                )}
                {result.downs.length > 0 && result.ups.length === 0 && (
                  <Text style={{ textAlign: 'center', color: colors.ink, marginTop: 8 }}>
                    On s'entraîne un peu plus facile en {result.downs.map((s) => (s === 'maths' ? 'maths' : 'français')).join(' et ')}, tu vas y arriver !
                  </Text>
                )}
                {result.gains.length > 0 && (
                  <Text style={{ textAlign: 'center', fontSize: 20, marginTop: 10 }}>
                    🃏 Jokers gagnés : {result.gains.join(' ')}
                  </Text>
                )}
                {result.gift && (
                  <Text style={{ textAlign: 'center', fontSize: 22, marginTop: 8 }}>
                    🎁 Nouveau cadeau : {result.gift}
                  </Text>
                )}
                <Pressable style={[styles.button, { marginTop: 16 }]} onPress={onNext}>
                  <Text style={styles.buttonText}>Plateau suivant ▶</Text>
                </Pressable>
              </>
            )}
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

// ============================================================
// Le Chemin des Dizaines (jeu bonus cache de "Le Bois des Nombres",
// competence maths) - travaille la numeration en base 10
// (dizaines/unites), pilier CP-CE1 de la methode de Singapour, absent du
// reste de l'app jusqu'ici.
//
// Reutilise le moteur de deplacement sur grille du Labyrinthe de la Grotte
// (meme generation de labyrinthe, meme glisser-deposer) : la ou le
// labyrinthe pose des questions "a cote" du trajet, ici c'est le trajet
// lui-meme (ramasser des jetons, les regrouper en paquets de 10) qui porte
// la notion enseignee.
//
// But du jeu : atteindre exactement un nombre cible annonce au depart, en
// ramassant des jetons disperses dans le labyrinthe et en les regroupant
// soi-meme en dizaines. Aucune penalite de type "retour au depart" - on
// ajuste jusqu'a tomber juste, dans un esprit de manipulation libre.
// ============================================================

// Cible un nombre a deux chiffres, grandissant avec le niveau reel de
// l'enfant sur ce jeu (9 au tout debut, jusqu'a 99 au niveau maximum).
function targetForDizainesRung(rung, maxRung) {
  const ratio = Math.max(0, Math.min(1, (rung - 1) / Math.max(1, maxRung - 1)));
  return Math.max(6, Math.round(9 + ratio * 90));
}

// Disperse des petits tas de jetons (1 a 4) sur les cases du labyrinthe
// (jamais la case de depart), en s'assurant qu'il y en a assez au total
// pour depasser la cible visee. Se rarefie avec le niveau : moins de tas,
// marge de securite plus fine - il faut explorer davantage pour trouver
// son compte, plutot que tomber dessus sans effort.
function placeJetonsDansLabyrinthe(rows, cols, target, rung = 1, maxRung = 21) {
  const ratioNiveau = Math.max(0, Math.min(1, (rung - 1) / Math.max(1, maxRung - 1)));
  const tauxCases = 0.45 - ratioNiveau * 0.22; // 45% au debut -> 23% au maximum
  // Marge de securite generale (exploration pas toujours optimale, quelques
  // jetons hors de portee) - le voleur ne mange plus dans une limite fixe
  // desormais : il reste immobile tant que l'enfant n'a pas bouge, puis
  // mange librement, donc c'est a l'enfant d'aller assez vite.
  const margeSecurite = Math.round(28 - ratioNiveau * 8); // 28 au debut -> 20 au maximum

  const cells = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (r === 0 && c === 0) continue; // jamais sur le depart
      cells.push({ r, c });
    }
  }
  const melange = shuffle(cells);
  const nbTas = Math.max(5, Math.round(melange.length * tauxCases));
  const jetons = new Map();
  let total = 0;
  let i = 0;
  while ((total < target + margeSecurite || i < nbTas) && i < melange.length) {
    const { r, c } = melange[i];
    const taille = 1 + Math.floor(Math.random() * 4);
    jetons.set(`${r},${c}`, taille);
    total += taille;
    i++;
  }
  return { jetons, cellsRestantes: melange.slice(i) };
}

// Quelques pieges fixes et visibles (jamais caches en surprise) : y
// marcher dessus renvoie au depart, mais l'enfant garde tout ce qu'il a
// deja ramasse - juste le trajet a refaire, pas la collecte perdue. Leur
// nombre grandit doucement avec le niveau.
function placePiegesDansLabyrinthe(cellsDisponibles, rung) {
  const nbPieges = Math.min(5, 1 + Math.floor(rung / 5));
  const pieges = new Set();
  for (let i = 0; i < Math.min(nbPieges, cellsDisponibles.length); i++) {
    pieges.add(`${cellsDisponibles[i].r},${cellsDisponibles[i].c}`);
  }
  return pieges;
}

// Portes a calcul mental : bloquent le passage tant que l'enfant n'a pas
// resolu un petit calcul adapte a son niveau. Une fois resolue, la porte
// reste ouverte pour le reste de la partie. Contrairement aux pieges,
// jamais de retour en arriere en cas d'erreur - juste "essaie encore".
function placePortesDansLabyrinthe(cellsDisponibles, rung) {
  const nbPortes = Math.min(4, 1 + Math.floor(rung / 6));
  const portes = new Set();
  for (let i = 0; i < Math.min(nbPortes, cellsDisponibles.length); i++) {
    portes.add(`${cellsDisponibles[i].r},${cellsDisponibles[i].c}`);
  }
  return portes;
}

// Genere un petit calcul mental (addition ou soustraction simple) adapte
// au niveau de l'enfant, pour les portes du Chemin des Dizaines - pas
// besoin de contenu en base, genere a la volee comme le reste du jeu.
function genererCalculPourRung(rung, maxRung) {
  const ratio = Math.max(0, Math.min(1, (rung - 1) / Math.max(1, maxRung - 1)));
  const maxNombre = Math.max(5, Math.round(6 + ratio * 90)); // 6 au debut -> 96 au maximum
  const soustraction = Math.random() < 0.5;
  let a, b, resultat;
  if (soustraction) {
    a = 2 + Math.floor(Math.random() * maxNombre);
    b = 1 + Math.floor(Math.random() * a);
    resultat = a - b;
  } else {
    a = 1 + Math.floor(Math.random() * maxNombre);
    b = 1 + Math.floor(Math.random() * maxNombre);
    resultat = a + b;
  }
  const question = `${a} ${soustraction ? '-' : '+'} ${b} = ?`;
  const options = new Set([resultat]);
  while (options.size < 3) {
    const ecart = 1 + Math.floor(Math.random() * 5);
    const leurre = Math.random() < 0.5 ? resultat + ecart : Math.max(0, resultat - ecart);
    options.add(leurre);
  }
  return { question, reponse: resultat, options: shuffle([...options]) };
}

// Vitesse du voleur (l'ecureuil) : plus rapide a mesure que le niveau
// grandit, mais toujours largement plus lent que l'enfant pour ne jamais
// donner de sensation de course contre la montre.
function vitesseVoleurPourRung(rung, maxRung) {
  const ratio = Math.max(0, Math.min(1, (rung - 1) / Math.max(1, maxRung - 1)));
  const debut = 1690; // 1300ms x 1.3 : 30% plus lent qu'avant au premier niveau
  const fin = 350; // 500ms x 0.7 : 30% plus rapide qu'avant au dernier niveau
  return Math.round(debut - ratio * (debut - fin));
}

function PorteCalculModal({ visible, calcul, onAnswer }) {
  if (!calcul) return null;
  return (
    <Modal visible={visible} animationType="fade" transparent>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
            <Text style={styles.modalTitle}>🚪 Une porte !</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 16 }}>
            <Text style={{ flex: 1, textAlign: 'center', fontSize: 20, fontWeight: '800', color: colors.ink }}>
              {calcul.question}
            </Text>
            <Pressable onPress={() => speakSmart(calcul.question.replace('?', 'combien'))} hitSlop={8}>
              <Text style={{ fontSize: 18 }}>🎤</Text>
            </Pressable>
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 10 }}>
            {calcul.options.map((opt, i) => (
              <Pressable
                key={i}
                style={styles.button}
                onPress={() => onAnswer(opt === calcul.reponse)}
              >
                <Text style={styles.buttonText}>{opt}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
}

function DizainesGridVisual({ cells, rows, cols, pos, visitedSet, jetons, pieges, portes, portesResolues, voleurPos, onTouchStart, onTouchMove, gridRef }) {
  const cellSize = MAZE_CELL_SIZE;
  const wallColor = '#3D2E4F';

  return (
    <View
      ref={gridRef}
      collapsable={false}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={(e) => onTouchStart(e.nativeEvent.pageX, e.nativeEvent.pageY)}
      onResponderMove={(e) => onTouchMove(e.nativeEvent.pageX, e.nativeEvent.pageY)}
      style={{ alignSelf: 'center', marginVertical: 8, backgroundColor: '#FFF3D6', borderRadius: 6 }}
    >
      {cells.map((row, r) => (
        <View key={r} style={{ flexDirection: 'row' }}>
          {row.map((cell, c) => {
            const isVisited = visitedSet.has(`${r},${c}`);
            const isPos = pos.r === r && pos.c === c;
            const isVoleur = voleurPos && voleurPos.r === r && voleurPos.c === c;
            const isPiege = pieges?.has(`${r},${c}`);
            const key = `${r},${c}`;
            const estPorteFermee = portes?.has(key) && !portesResolues?.has(key);
            const estPorteOuverte = portes?.has(key) && portesResolues?.has(key);
            const jetonCount = jetons.get(key);
            return (
              <View
                key={c}
                style={{
                  width: cellSize,
                  height: cellSize,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: estPorteFermee ? '#E6D2F5' : isVisited ? '#F5DFA0' : '#FFFCF2',
                  borderTopWidth: cell.top ? 2 : 0,
                  borderBottomWidth: cell.bottom ? 2 : 0,
                  borderLeftWidth: cell.left ? 2 : 0,
                  borderRightWidth: cell.right ? 2 : 0,
                  borderColor: wallColor,
                }}
              >
                {isPos && <Text style={{ fontSize: cellSize * 0.6 }}>🧑</Text>}
                {!isPos && isVoleur && <Text style={{ fontSize: cellSize * 0.6 }}>🐿️</Text>}
                {!isPos && !isVoleur && isPiege && <Text style={{ fontSize: cellSize * 0.5 }}>🕳️</Text>}
                {!isPos && !isVoleur && estPorteFermee && <Text style={{ fontSize: cellSize * 0.5 }}>🚪</Text>}
                {!isPos && !isVoleur && estPorteOuverte && <Text style={{ fontSize: cellSize * 0.4 }}>🔓</Text>}
                {!isPos && !isVoleur && !isPiege && !estPorteFermee && !estPorteOuverte && jetonCount > 0 && (
                  <Text style={{ fontSize: cellSize * 0.45 }}>🌾{jetonCount}</Text>
                )}
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}

function CheminDizainesScreen({ route, navigation }) {
  const memosConfig = useRef(null);
  useEffect(() => { fetchMemosConfig(route.params.profil.famille_id).then((cfg) => { memosConfig.current = cfg; }); }, []);
  useEffect(() => { stopBgMusic(); }, []);

  const { profil } = route.params;
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const gameMaxRung = rungFromGradeAndPalier('6e', 3); // retour de Thierry : plafond releve, cm2 etait atteint trop vite par certains enfants
  const { rows, cols } = useMemo(
    // Cet ecran a en plus des badges et des boutons sous la grille (contrairement
    // au labyrinthe simple) - on reserve donc davantage d'espace que la fonction
    // partagee ne le fait par defaut, pour que rien ne deborde et que l'ecran
    // n'ait jamais besoin de defiler pendant qu'on glisse le doigt sur la grille.
    () => mazeGridDimensionsForScreen(screenWidth, screenHeight - 150),
    [screenWidth, screenHeight]
  );
  const [miniJeuId, setMiniJeuId] = useState(null);
  const [rung, setRung] = useState(() => rungFromGradeAndPalier(profil.niveau_defaut, 1));
  const toastNiveau = useNiveauSuperieurDetector(rung, miniJeuId, profil.id);
  const [cells, setCells] = useState(null);
  const [pos, setPos] = useState({ r: 0, c: 0 });
  const [visitedSet, setVisitedSet] = useState(() => new Set());
  const [jetonsRestants, setJetonsRestants] = useState(() => new Map());
  const [pieges, setPieges] = useState(() => new Set());
  const [portes, setPortes] = useState(() => new Set());
  const [portesResolues, setPortesResolues] = useState(() => new Set());
  const [porteActive, setPorteActive] = useState(null);
  const [voleurPos, setVoleurPos] = useState(null);
  const [enVrac, setEnVrac] = useState(0);
  const [dizaines, setDizaines] = useState(0);
  const [target, setTarget] = useState(10);
  const [feedback, setFeedback] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionDone, setSessionDone] = useState(false);
  const [sessionSummary, setSessionSummary] = useState(null);
  const startedAt = useRef(Date.now());
  const cellsRef = useRef(null);
  const posRef = useRef({ r: 0, c: 0 });
  const finishedRef = useRef(false);
  const gridRef = useRef(null);
  const jetonsRestantsRef = useRef(new Map());
  const piegesRef = useRef(new Set());
  const portesRef = useRef(new Set());
  const portesResoluesRef = useRef(new Set());
  const porteActiveRef = useRef(false); // bloque le deplacement pendant qu'une porte est posee
  const voleurPosRef = useRef(null);
  const voleurTimerRef = useRef(null);
  const voleurDemarreRef = useRef(false); // ne bouge/mange qu'apres le premier pas de l'enfant
  const calibErreursCalculRef = useRef(0); // portes ratees + verifications fausses (signal d'erreur pour le calibrage)

  // Calibrage adaptatif : une "manche" de calibrage est un labyrinthe
  // complet (atteindre le nombre cible), donc 3 montee max, 2 descente
  // max. Le signal d'erreur est le calcul (portes ratees, verifications
  // fausses) - pas les pieges ni le voleur, qui relevent plus de
  // l'exploration/chance que du calcul lui-meme.
  const [calibPhase, setCalibPhase] = useState('checking');
  const [calibRoundIndex, setCalibRoundIndex] = useState(0);
  const calibCurrentRungRef = useRef(1);
  const calibStepPhaseRef = useRef('montee');
  const calibRoundsMonteeRef = useRef(0);
  const calibRoundsDescenteRef = useRef(0);
  const CALIB_SAUTS_MONTEE = [3, 6, 6];

  const loadNiveau = useCallback((currentRung) => {
    setLoading(true);
    if (voleurTimerRef.current) clearInterval(voleurTimerRef.current);
    const generated = generateMazeWalls(rows, cols, currentRung, gameMaxRung);
    const cible = targetForDizainesRung(currentRung, gameMaxRung);
    const { jetons, cellsRestantes } = placeJetonsDansLabyrinthe(rows, cols, cible, currentRung, gameMaxRung);
    const cellsMelangees = shuffle(cellsRestantes);
    const piegesPlaces = placePiegesDansLabyrinthe(cellsMelangees, currentRung);
    const cellsPourPortes = cellsMelangees.filter((c) => !piegesPlaces.has(`${c.r},${c.c}`));
    const portesPlacees = placePortesDansLabyrinthe(cellsPourPortes, currentRung);
    // Le voleur demarre a un endroit aleatoire du labyrinthe (jamais sur
    // la case de depart de l'enfant), plutot que toujours au coin oppose.
    let voleurDepart = { r: rows - 1, c: cols - 1 };
    for (let tentative = 0; tentative < 20; tentative++) {
      const r = Math.floor(Math.random() * rows);
      const c = Math.floor(Math.random() * cols);
      if (r !== 0 || c !== 0) {
        voleurDepart = { r, c };
        break;
      }
    }
    cellsRef.current = generated;
    posRef.current = { r: 0, c: 0 };
    finishedRef.current = false;
    jetonsRestantsRef.current = jetons;
    piegesRef.current = piegesPlaces;
    portesRef.current = portesPlacees;
    portesResoluesRef.current = new Set();
    porteActiveRef.current = false;
    voleurDemarreRef.current = false;
    calibErreursCalculRef.current = 0;
    voleurPosRef.current = voleurDepart;
    setCells(generated);
    setPos({ r: 0, c: 0 });
    setVisitedSet(new Set(['0,0']));
    setJetonsRestants(jetons);
    setPieges(piegesPlaces);
    setPortes(portesPlacees);
    setPortesResolues(new Set());
    setPorteActive(null);
    setVoleurPos(voleurDepart);
    setEnVrac(0);
    setDizaines(0);
    setTarget(cible);
    setFeedback(null);
    speakSmart(`Va chercher ${cible} jetons ! Marche sur les tas pour les ramasser.`);
    setLoading(false);
  }, [rows, cols, gameMaxRung]);

  // Deplacement automatique du voleur (l'ecureuil) : il cherche activement
  // le tas de jetons le plus proche et se dirige droit dessus (via un
  // parcours en largeur, comme pour le tresor du labyrinthe), plutot que
  // d'errer au hasard - retour utilisateur : il fallait qu'il "aille
  // chercher" quelque chose, pas se balader sans but. S'il n'y a plus
  // aucun jeton a recolter, il erre au hasard en dernier recours. Il
  // grignote les tas sur lesquels il passe, et vole la collecte de
  // l'enfant s'ils se retrouvent sur la meme case (sans jamais le
  // repositionner, juste sa collecte qui repart a zero - pas de retour au
  // depart pour ce cas-la, contrairement aux pieges fixes).
  useEffect(() => {
    if (!cells || finishedRef.current) return;
    const vitesse = vitesseVoleurPourRung(rung, gameMaxRung);
    const timer = setInterval(() => {
      // N'agit qu'une fois que l'enfant a fait son premier pas - avant ca,
      // il reste immobile. Comme ca, il ne peut jamais rien manger avant
      // meme que la partie ait commence pour de vrai.
      if (!voleurDemarreRef.current) return;
      if (finishedRef.current || !cellsRef.current || !voleurPosRef.current) return;
      // Le voleur s'arrete aussi pendant qu'une porte a calcul mental est
      // ouverte - sinon il continuait a bouger (et pouvait voler la
      // recolte) pendant que l'enfant est bloque, sans pouvoir se
      // deplacer pour l'esquiver. Trouve en simulant une vraie partie.
      if (porteActiveRef.current) return;
      const { r, c } = voleurPosRef.current;
      let nr = null, nc = null;

      if (jetonsRestantsRef.current.size > 0) {
        const dist = bfsDistances(cellsRef.current, rows, cols, r, c);
        let meilleure = null;
        let meilleureDist = Infinity;
        for (const key of jetonsRestantsRef.current.keys()) {
          const [tr, tc] = key.split(',').map(Number);
          const d = dist[tr]?.[tc];
          if (d != null && d > 0 && d < meilleureDist) {
            meilleureDist = d;
            meilleure = { r: tr, c: tc };
          }
        }
        if (meilleure) {
          const chemin = bfsPath(cellsRef.current, dist, r, c, meilleure.r, meilleure.c);
          if (chemin.length > 1) {
            nr = chemin[1].r;
            nc = chemin[1].c;
          }
        }
      }

      if (nr === null) {
        // Plus rien a recolter (ou chemin introuvable) : erre au hasard.
        const directions = shuffle([[-1, 0], [1, 0], [0, -1], [0, 1]]);
        for (const [dr, dc] of directions) {
          if (canMove(cellsRef.current, r, c, dr, dc)) {
            nr = r + dr;
            nc = c + dc;
            break;
          }
        }
      }

      if (nr === null) return; // completement bloque, ne devrait pas arriver

      voleurPosRef.current = { r: nr, c: nc };
      setVoleurPos({ r: nr, c: nc });
      const key = `${nr},${nc}`;
      if (jetonsRestantsRef.current.has(key)) {
        jetonsRestantsRef.current = new Map(jetonsRestantsRef.current);
        jetonsRestantsRef.current.delete(key);
        setJetonsRestants(jetonsRestantsRef.current);
      }
      if (posRef.current.r === nr && posRef.current.c === nc) {
        setEnVrac(0);
        setDizaines(0);
        setFeedback('Le voleur a filé avec tes jetons !');
        speakSmart("Attention, l'écureuil a volé ta récolte !");
      }
    }, vitesse);
    voleurTimerRef.current = timer;
    return () => clearInterval(timer);
  }, [cells, rung, gameMaxRung]);

  useEffect(() => {
    (async () => {
      const { data: jeu } = await supabase.from('mini_jeux').select('id').eq('code', 'chemin_dizaines').single();
      if (!jeu) return;
      setMiniJeuId(jeu.id);

      const { data: prog } = await supabase
        .from('progression')
        .select('palier_actuel')
        .eq('profil_id', profil.id)
        .eq('mini_jeu_id', jeu.id)
        .maybeSingle();

      if (!prog) {
        // Tout premier lancement de ce jeu pour cet enfant : on explique
        // les symboles avant de commencer, pour qu'il ne les decouvre pas
        // par accident en cours de partie, puis on lance le calibrage
        // adaptatif plutot que de partir directement sur le niveau
        // scolaire par defaut.
        await speakSmart(
          "Bienvenue dans le Chemin des Dizaines ! Attention aux pièges, ce sont des petits trous : ils te renvoient au départ. Les portes te demandent un petit calcul pour s'ouvrir. Et fais attention à l'écureuil : s'il te touche, il vole ta récolte !"
        );
        const base = Math.min(gameMaxRung, rungFromGradeAndPalier(profil.niveau_defaut, 1));
        calibCurrentRungRef.current = base;
        calibStepPhaseRef.current = 'montee';
        calibRoundsMonteeRef.current = 0;
        calibRoundsDescenteRef.current = 0;
        setCalibRoundIndex(0);
        setCalibPhase('calibrating');
        loadNiveau(base);
        return;
      }

      const startRung = Math.min(prog.palier_actuel, gameMaxRung);
      setRung(startRung);
      setCalibPhase('play');
      loadNiveau(startRung);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profil.id, rows, cols]);

  function terminerCalibrageDizaines(finalRung) {
    (async () => {
      try {
        await supabase.from('progression').upsert(
          {
            profil_id: profil.id,
            mini_jeu_id: miniJeuId,
            palier_actuel: finalRung,
            details: { streak: 0 },
            temps_reference_secondes: null,
            echecs_consecutifs: 0,
          },
          { onConflict: 'profil_id,mini_jeu_id' }
        );
      } catch (e) {
        // Non bloquant.
      }
    })();
    setRung(finalRung);
    setCalibPhase('play');
    loadNiveau(finalRung);
  }

  function handleCalibrationResultDizaines(isCorrect) {
    setCalibRoundIndex((i) => i + 1);
    if (calibStepPhaseRef.current === 'montee') {
      calibRoundsMonteeRef.current += 1;
      if (!isCorrect) {
        calibStepPhaseRef.current = 'descente';
        calibCurrentRungRef.current = Math.max(1, calibCurrentRungRef.current - 3);
        loadNiveau(calibCurrentRungRef.current);
        return;
      }
      if (calibRoundsMonteeRef.current >= 3) {
        terminerCalibrageDizaines(Math.min(gameMaxRung, calibCurrentRungRef.current));
        return;
      }
      const saut = CALIB_SAUTS_MONTEE[calibRoundsMonteeRef.current] ?? 6;
      calibCurrentRungRef.current = Math.min(gameMaxRung, calibCurrentRungRef.current + saut);
      loadNiveau(calibCurrentRungRef.current);
      return;
    }

    calibRoundsDescenteRef.current += 1;
    if (isCorrect) {
      terminerCalibrageDizaines(Math.min(gameMaxRung, calibCurrentRungRef.current));
      return;
    }
    if (calibRoundsDescenteRef.current >= 2) {
      terminerCalibrageDizaines(Math.min(gameMaxRung, calibCurrentRungRef.current));
      return;
    }
    calibCurrentRungRef.current = Math.max(1, calibCurrentRungRef.current - 3);
    loadNiveau(calibCurrentRungRef.current);
  }

  async function finishSession() {
    if (!miniJeuId || finishedRef.current) return;
    finishedRef.current = true;
    const durationSeconds = Math.round((Date.now() - startedAt.current) / 1000);
    const newRung = Math.min(gameMaxRung, rung + 1);
    const precomputedRung = {
      newRung,
      direction: newRung > rung ? 'up' : 'same',
      raison: newRung > rung ? 'parfait_rapide' : 'encore_un_effort',
    };
    const summary = await completeSession({
      profil, miniJeuId, currentRung: rung,
      erreursTotal: 0,
      dureeSecondes: durationSeconds,
      totalRounds: Math.max(1, Math.round(target / 10)),
      startedAt: startedAt.current,
      maxRung: gameMaxRung,
      precomputedRung,
    });
    setSessionSummary(summary);
    setSessionDone(true);
  }

  function proceedToNextActivity() {
    const newRung = sessionSummary?.newRung ?? rung;
    setSessionDone(false);
    startedAt.current = Date.now();
    setRung(newRung);
    loadNiveau(newRung);
  }

  function tryMoveTo(r, c) {
    if (finishedRef.current || !cellsRef.current || porteActiveRef.current) return;
    if (r < 0 || r >= rows || c < 0 || c >= cols) return;
    const { r: pr, c: pc } = posRef.current;
    if (r === pr && c === pc) return;
    const dr = r - pr, dc = c - pc;
    if (Math.abs(dr) + Math.abs(dc) !== 1) return;
    if (!canMove(cellsRef.current, pr, pc, dr, dc)) return;

    // Premier mouvement reel de l'enfant sur cette carte : c'est le signal
    // qui reveille le voleur, jusque-la il reste immobile.
    voleurDemarreRef.current = true;

    const key = `${r},${c}`;

    // Piege fixe et visible : renvoie au depart, mais l'enfant garde tout
    // ce qu'il a deja ramasse - seul le trajet est a refaire.
    if (piegesRef.current.has(key)) {
      posRef.current = { r: 0, c: 0 };
      setPos({ r: 0, c: 0 });
      setVisitedSet(new Set(['0,0']));
      setFeedback('Un piège ! Retour au départ (tu gardes ta récolte).');
      speakSmart('Oups, un piège ! Retour au départ, mais tu gardes ta récolte.');
      return;
    }

    // Porte a calcul mental : bloque le passage tant qu'elle n'est pas
    // resolue. Une fois franchie, elle reste ouverte pour la suite.
    if (portesRef.current.has(key) && !portesResoluesRef.current.has(key)) {
      porteActiveRef.current = true;
      const calcul = genererCalculPourRung(rung, gameMaxRung);
      setPorteActive({ ...calcul, cellKey: key, r, c });
      return;
    }

    posRef.current = { r, c };
    setPos({ r, c });
    setVisitedSet((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });

    // Ramassage automatique en marchant sur un tas de jetons, et
    // regroupement automatique en bottes de dix des que possible - plus
    // besoin de bouton "Faire un paquet", ca se fait tout seul.
    const qte = jetonsRestantsRef.current.get(key);
    if (qte) {
      jetonsRestantsRef.current = new Map(jetonsRestantsRef.current);
      jetonsRestantsRef.current.delete(key);
      setJetonsRestants(jetonsRestantsRef.current);
      speakSmart(`Plus ${qte} !`);
      setEnVrac((v) => {
        const total = v + qte;
        const nouvellesBottes = Math.floor(total / 10);
        if (nouvellesBottes > 0) {
          setDizaines((d) => d + nouvellesBottes);
          setTimeout(() => {
            speakSmart(nouvellesBottes > 1 ? `${nouvellesBottes} nouvelles bottes de dix !` : 'Une nouvelle botte de dix !');
          }, 600);
        }
        return total % 10;
      });
    }

    // Si l'enfant arrive sur la case du voleur, il se fait voler toute sa
    // recolte ET renvoyer au depart (plus severe qu'avant : avant, il ne
    // faisait que perdre la recolte sans se deplacer).
    if (voleurPosRef.current && voleurPosRef.current.r === r && voleurPosRef.current.c === c) {
      setEnVrac(0);
      setDizaines(0);
      posRef.current = { r: 0, c: 0 };
      setPos({ r: 0, c: 0 });
      setVisitedSet(new Set(['0,0']));
      setFeedback('Le voleur a filé avec tes bottes ! Retour au départ.');
      speakSmart("Attention, l'écureuil a volé tes bottes ! Retour au départ.");
    }
  }

  function handlePorteReponse(correct) {
    if (!porteActive) return;
    if (correct) {
      portesResoluesRef.current = new Set(portesResoluesRef.current);
      portesResoluesRef.current.add(porteActive.cellKey);
      setPortesResolues(new Set(portesResoluesRef.current));
      speakSmart('Bravo, la porte s\'ouvre !');
      const { r, c } = porteActive;
      setPorteActive(null);
      porteActiveRef.current = false;
      // On avance directement dans la case maintenant ouverte.
      tryMoveTo(r, c);
    } else {
      calibErreursCalculRef.current += 1;
      speakSmart('Essaie encore !');
      setPorteActive(null);
      porteActiveRef.current = false;
    }
  }

  // Glissement RELATIF plutot que position absolue : ou que le doigt se
  // pose sur la grille, glisser dans une direction fait avancer le
  // personnage pas a pas dans cette direction - le doigt n'a plus besoin
  // d'etre exactement sur le personnage, donc il ne cache plus la vue sur
  // le chemin (retour utilisateur).
  const touchAnchorRef = useRef(null);
  const PAS_GLISSEMENT = MAZE_CELL_SIZE * 0.7; // distance a glisser pour declencher un pas

  function onTouchStart(pageX, pageY) {
    touchAnchorRef.current = { x: pageX, y: pageY };
  }

  function onTouchMove(pageX, pageY) {
    if (!touchAnchorRef.current) {
      touchAnchorRef.current = { x: pageX, y: pageY };
      return;
    }
    const dx = pageX - touchAnchorRef.current.x;
    const dy = pageY - touchAnchorRef.current.y;
    if (Math.abs(dx) < PAS_GLISSEMENT && Math.abs(dy) < PAS_GLISSEMENT) return;

    const { r, c } = posRef.current;
    let nr = r, nc = c;
    if (Math.abs(dx) > Math.abs(dy)) {
      nc = c + (dx > 0 ? 1 : -1);
    } else {
      nr = r + (dy > 0 ? 1 : -1);
    }
    tryMoveTo(nr, nc);
    // On redemarre la mesure a partir d'ici, pour un glissement continu
    // qui fait avancer le personnage pas a pas tant que le doigt bouge.
    touchAnchorRef.current = { x: pageX, y: pageY };
  }

  function retirerUnEnVrac() {
    if (enVrac === 0 && dizaines > 0) {
      // Plus rien "en vrac" a retirer : on defait une dizaine pour
      // pouvoir continuer - retour de Thierry, sinon impossible de
      // corriger un total qui tombe pile sur un multiple de dix.
      setDizaines((d) => d - 1);
      setEnVrac(9);
      speakSmart('Une botte de dix est défaite !');
      return;
    }
    setEnVrac((v) => Math.max(0, v - 1));
  }

  // A partir du CE1, le compte des bottes et des jetons en vrac n'est plus
  // affiche en direct - l'enfant doit suivre son compte de tete, comme un
  // vrai calcul mental. Le Joker permet de "tricher" en revelant le
  // total exact, mais ca a un prix : entre 1 et 10 jetons sont perdus au
  // hasard a chaque utilisation, en contrepartie.
  function utiliserJoker() {
    const total = dizaines * 10 + enVrac;
    const perte = Math.min(total, 1 + Math.floor(Math.random() * 10));
    const nouveauTotal = total - perte;
    setDizaines(Math.floor(nouveauTotal / 10));
    setEnVrac(nouveauTotal % 10);
    const msg = `Tu avais ${total} ! Le joker t'en prend ${perte}, il t'en reste ${nouveauTotal}.`;
    setFeedback(msg);
    speakSmart(msg);
  }

  function verifier() {
    const total = dizaines * 10 + enVrac;
    if (total === target) {
      maybePlayMemo(memosConfig.current, 'bonne_reponse');
      speakSmart('Bravo, le compte est bon !');
      setFeedback(null);
      if (calibPhase === 'calibrating') {
        const isCorrect = calibErreursCalculRef.current === 0;
        setTimeout(() => handleCalibrationResultDizaines(isCorrect), 400);
      } else {
        setTimeout(finishSession, 400);
      }
    } else if (total < target) {
      calibErreursCalculRef.current += 1;
      maybePlayMemo(memosConfig.current, 'mauvaise_reponse');
      const manque = target - total;
      setFeedback(`Il en manque encore ${manque} !`);
      speakSmart(`Il en manque encore ${manque} !`);
    } else {
      calibErreursCalculRef.current += 1;
      maybePlayMemo(memosConfig.current, 'mauvaise_reponse');
      const trop = total - target;
      setFeedback(`Il y en a ${trop} de trop !`);
      speakSmart(`Il y en a ${trop} de trop !`);
    }
  }

  // A partir du CE1, l'enfant compte de tete plutot que de voir le total
  // affiche en direct - le Joker (avec son cout) prend le relais du
  // comptage en direct des badges.
  const calculDeTeteActif = rung >= rungFromGradeAndPalier('ce1', 1);

  if (sessionDone) {
    return (
      <SessionEndScreen
        profil={profil}
        summary={sessionSummary}
        navigation={navigation}
        onContinue={proceedToNextActivity}
      />
    );
  }

  if (loading || !cells) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.mossDeep} />
      </View>
    );
  }

  return (
    <ScrollView
      scrollEnabled={false}
      contentContainerStyle={[styles.gameScreenScroll, { backgroundColor: '#FFF3D6', paddingTop: 6, paddingBottom: 6 }]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, marginBottom: 4 }}>
        <Pressable onPress={() => navigation.goBack()}>
          <Text style={styles.back}>‹</Text>
        </Pressable>
        {calibPhase === 'calibrating' ? <TestNiveauPill /> : (
          <Text style={{ fontSize: 15, fontWeight: '800', color: colors.ink, marginLeft: 6, flex: 1 }}>🌾 Le Chemin des Dizaines</Text>
        )}
        {calibPhase === 'play' && (
          <Pressable
            onPress={() => {
              Alert.alert(
                'Refaire le calibrage ?',
                "On va refaire quelques parcours pour retrouver le bon niveau. C'est rapide !",
                [
                  { text: 'Annuler', style: 'cancel' },
                  {
                    text: 'Oui, on y va !',
                    onPress: () => {
                      const base = Math.min(gameMaxRung, rungFromGradeAndPalier(profil.niveau_defaut, 1));
                      calibCurrentRungRef.current = base;
                      calibStepPhaseRef.current = 'montee';
                      calibRoundsMonteeRef.current = 0;
                      calibRoundsDescenteRef.current = 0;
                      setCalibRoundIndex(0);
                      setCalibPhase('calibrating');
                      loadNiveau(base);
                    },
                  },
                ]
              );
            }}
            hitSlop={10}
          >
            <Text style={{ fontSize: 18 }}>🔄</Text>
          </Pressable>
        )}
      </View>

      {calibPhase === 'calibrating' && (
        <Text style={{ textAlign: 'center', color: colors.mossDeep, fontWeight: '700', marginBottom: 4 }}>
          Manche {calibRoundIndex + 1}
        </Text>
      )}

      <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 14, marginBottom: 6 }}>
        <View style={styles.dizainesBadge}>
          <Text style={styles.dizainesBadgeText}>🎯 {target}</Text>
        </View>
        {calculDeTeteActif ? (
          <Pressable style={styles.dizainesBadge} onPress={utiliserJoker}>
            <Text style={styles.dizainesBadgeText}>🃏 Joker</Text>
          </Pressable>
        ) : (
          <>
            <View style={styles.dizainesBadge}>
              <Text style={styles.dizainesBadgeText}>📦 {dizaines} dizaine{dizaines > 1 ? 's' : ''}</Text>
            </View>
            <View style={styles.dizainesBadge}>
              <Text style={styles.dizainesBadgeText}>🌾 {enVrac}</Text>
            </View>
          </>
        )}
      </View>

      <NiveauBadge rung={rung} />
      {toastNiveau != null && <NiveauSuperieurToast rung={toastNiveau} />}

      {feedback && (
        <Text style={{ textAlign: 'center', color: colors.mossDeep, fontWeight: '700', marginBottom: 4 }}>
          {feedback}
        </Text>
      )}

      <DizainesGridVisual
        cells={cells}
        rows={rows}
        cols={cols}
        pos={pos}
        visitedSet={visitedSet}
        jetons={jetonsRestants}
        pieges={pieges}
        portes={portes}
        portesResolues={portesResolues}
        voleurPos={voleurPos}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        gridRef={gridRef}
      />

      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 10, marginTop: 8, flexWrap: 'wrap' }}>
        {(enVrac > 0 || dizaines > 0) && (
          <Pressable style={[styles.button, { backgroundColor: '#E0C9A6' }]} onPress={retirerUnEnVrac}>
            <Text style={styles.buttonText}>↩️ Retirer un jeton</Text>
          </Pressable>
        )}
      </View>
      <Pressable style={[styles.button, { marginTop: 10, marginHorizontal: 40 }]} onPress={verifier}>
        <Text style={styles.buttonText}>✅ C'est bon !</Text>
      </Pressable>

      <PorteCalculModal
        visible={porteActive != null}
        calcul={porteActive}
        onAnswer={handlePorteReponse}
      />
    </ScrollView>
  );
}

// ============================================================
// Les Barres de Luma (jeu normal de "Le Bois des Nombres", competence
// maths) - modelisation en barres, le pilier le plus central de la
// methode de Singapour, absent du reste de l'app.
//
// Contrairement a la Balance (comparaison par equilibre), ici on
// compare/compose des quantites par LONGUEUR DE BARRES empilables - base
// des futurs problemes CE1-CE2 (complements a 10, additions imagees).
//
// Progression en 3 paliers, du plus simple au plus abstrait :
//  1) Comparaison (MS-GS) : deux barres deja construites, laquelle est la
//     plus longue/courte - juste taper la bonne barre.
//  2) Construction (CP-CE1) : un nombre cible est donne, l'enfant ajoute
//     des blocs un par un (au tap, pas de vrai glisser - plus fiable) pour
//     construire une barre de la bonne longueur.
//  3) Complement a dix (CE1-CE2) : une barre est deja partiellement
//     remplie, l'enfant ajoute les blocs manquants pour arriver a dix.
//
// Contenu genere proceduralement (comme le labyrinthe), pas besoin de
// contenu en base.
// ============================================================

const BARRE_BLOC_TAILLE = 34;
const BARRE_COULEURS = ['#7BB6E8', '#F2A65A', '#8FD19E', '#E8899A', '#C9A6E8'];

// 4 paliers, du plus concret au plus abstrait (esprit Singapour), qui
// montent vraiment jusqu'au niveau CE2 - avant, la difficulte plafonnait
// beaucoup trop bas (toujours des barres de 10 maximum, complement a 10
// systematique, jamais plus dur meme au cran le plus eleve).
function barresLumaModeForRung(rung) {
  if (rung <= 4) return 'comparaison';
  if (rung <= 9) return 'construction';
  if (rung <= 14) return 'complementRond';
  return 'toutEtPartie';
}

function rondCibleForRung(rung) {
  if (rung <= 11) return 10;
  if (rung <= 12) return 20;
  if (rung <= 13) return 30;
  return 50;
}

function genererMancheBarres(rung, maxRung = MAX_CONTENT_RUNG) {
  const mode = barresLumaModeForRung(rung);
  if (mode === 'comparaison') {
    const max = Math.min(9, 3 + Math.floor(rung / 2));
    let a = 1 + Math.floor(Math.random() * max);
    let b = 1 + Math.floor(Math.random() * max);
    while (b === a) b = 1 + Math.floor(Math.random() * max);
    const veutPlusLongue = Math.random() < 0.5;
    return {
      mode,
      barreA: a,
      barreB: b,
      consigne: veutPlusLongue ? 'Touche la barre la plus longue !' : 'Touche la barre la plus courte !',
      bonneReponse: veutPlusLongue ? (a > b ? 'A' : 'B') : (a < b ? 'A' : 'B'),
    };
  }
  if (mode === 'construction') {
    const max = 4 + Math.floor((rung - 5) * 2.2); // 4 a ~15
    const cible = 3 + Math.floor(Math.random() * (max - 2));
    return {
      mode,
      cible,
      consigne: `Construis une barre de ${cible} !`,
    };
  }
  if (mode === 'complementRond') {
    const cible = rondCibleForRung(rung);
    const deja = 1 + Math.floor(Math.random() * (cible - 1));
    return {
      mode,
      deja,
      cible,
      consigne: `Il y a déjà ${deja}. Complète jusqu'à ${cible} !`,
    };
  }
  // toutEtPartie : le tout et une partie sont donnes, il faut construire
  // l'autre partie (vraie soustraction posee via un modele en barres).
  // Ratio dynamique par rapport au vrai plafond du jeu (pas un diviseur
  // fixe cale sur l'ancien plafond 21) - retour de Thierry : sinon ce
  // mode arretait de progresser des le rang 21, meme apres avoir releve
  // le plafond a 24.
  const ratio = Math.max(0, Math.min(1, (rung - 15) / Math.max(1, maxRung - 15)));
  const tout = Math.round(24 + ratio * 66); // 24 a 90
  const part1 = Math.max(4, Math.round(tout * (0.25 + Math.random() * 0.35)));
  const part2 = tout - part1;
  return {
    mode,
    tout,
    part1,
    cible: part2,
    consigne: `Le tout vaut ${tout}. Une partie vaut ${part1}. Construis l'autre partie !`,
  };
}

// Barre CONCRETE (cases unitaires comptables une par une) - utilisee pour
// la comparaison et la construction simple, quand les nombres restent
// petits. Jamais de case vide en pointilles : seuls les blocs deja poses
// sont affiches, sinon il suffit de remplir les trous visibles sans
// vraiment calculer (defaut releve par l'utilisateur).
function BarreConcrete({ blocs, couleur }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 3, maxWidth: 260 }}>
      {Array.from({ length: blocs }).map((_, i) => (
        <View
          key={i}
          style={{ width: BARRE_BLOC_TAILLE, height: BARRE_BLOC_TAILLE, borderRadius: 8, backgroundColor: couleur }}
        />
      ))}
    </View>
  );
}

// Barre ABSTRAITE (longueur proportionnelle, comme un vrai modele en
// barres) - utilisee pour les grands nombres (complement a un nombre rond,
// tout et une partie), pour rester lisible sans afficher des dizaines de
// petites cases. La largeur donne une idee de grandeur, le chiffre donne
// la valeur exacte.
function BarreAbstraite({ valeur, valeurMax, couleur, hauteur = 40 }) {
  const largeurMax = 260;
  const largeur = Math.max(24, Math.round((valeur / Math.max(1, valeurMax)) * largeurMax));
  return (
    <View style={{ width: largeur, height: hauteur, borderRadius: 8, backgroundColor: couleur, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontWeight: '800', color: '#fff', fontSize: 15 }}>{valeur}</Text>
    </View>
  );
}

function BarresLumaScreen({ route, navigation }) {
  const memosConfig = useRef(null);
  useEffect(() => { fetchMemosConfig(route.params.profil.famille_id).then((cfg) => { memosConfig.current = cfg; }); }, []);
  useEffect(() => { stopBgMusic(); }, []);

  const { profil } = route.params;
  const gameMaxRung = rungFromGradeAndPalier('6e', 3); // retour de Thierry : plafond releve, cm2 etait atteint trop vite par certains enfants
  const [miniJeuId, setMiniJeuId] = useState(null);
  const [rung, setRung] = useState(() => rungFromGradeAndPalier(profil.niveau_defaut, 1));
  const toastNiveau = useNiveauSuperieurDetector(rung, miniJeuId, profil.id);
  const [manche, setManche] = useState(null);
  const [reponduComparaison, setReponduComparaison] = useState(false); // bloque les taps en rafale sur A/B apres une premiere reponse
  const [construitBlocs, setConstruitBlocs] = useState(0);
  const [feedback, setFeedback] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionDone, setSessionDone] = useState(false);
  const [sessionSummary, setSessionSummary] = useState(null);
  const startedAt = useRef(Date.now());
  const finishedRef = useRef(false);
  const erreursRef = useRef(0);

  // Calibrage adaptatif (identique en principe a celui des autres jeux) :
  // 'checking' -> verifie s'il existe deja une progression ; 'calibrating'
  // -> teste rapidement le niveau (montee jusqu'a 4 manches, puis descente
  // fine jusqu'a 3 manches de plus si une erreur a ete rencontree) ;
  // 'play' -> jeu normal. Seules les ERREURS determinent la montee/descente,
  // jamais le temps de reponse.
  const [calibPhase, setCalibPhase] = useState('checking');
  const [calibRoundIndex, setCalibRoundIndex] = useState(0);
  const calibCurrentRungRef = useRef(1);
  const calibStepPhaseRef = useRef('montee'); // 'montee' | 'descente'
  const calibRoundsMonteeRef = useRef(0);
  const calibRoundsDescenteRef = useRef(0);
  const CALIB_SAUTS_MONTEE = [2, 4, 6, 6];

  const nouvelleManche = useCallback((currentRung) => {
    const m = genererMancheBarres(currentRung, gameMaxRung);
    setManche(m);
    setConstruitBlocs(0);
    setFeedback(null);
    setReponduComparaison(false);
    speakSmart(m.consigne);
    setLoading(false);
  }, []);

  function terminerCalibrage(jeuId, finalRung) {
    (async () => {
      try {
        await supabase.from('progression').upsert(
          {
            profil_id: profil.id,
            mini_jeu_id: jeuId,
            palier_actuel: finalRung,
            details: { streak: 0 },
            temps_reference_secondes: null,
            echecs_consecutifs: 0,
          },
          { onConflict: 'profil_id,mini_jeu_id' }
        );
      } catch (e) {
        // Non bloquant : le jeu demarre quand meme au bon niveau pour
        // cette session, meme si la sauvegarde a echoue.
      }
    })();
    setRung(finalRung);
    erreursRef.current = 0;
    setCalibPhase('play');
    nouvelleManche(finalRung);
  }

  function handleCalibrationResult(jeuId, isCorrect) {
    setTimeout(() => {
      setCalibRoundIndex((i) => i + 1);
      if (calibStepPhaseRef.current === 'montee') {
        calibRoundsMonteeRef.current += 1;
        if (!isCorrect) {
          calibStepPhaseRef.current = 'descente';
          calibCurrentRungRef.current = Math.max(1, calibCurrentRungRef.current - 2);
          setManche(null);
          setLoading(true);
          const m = genererMancheBarres(calibCurrentRungRef.current, gameMaxRung);
          setManche(m);
          setConstruitBlocs(0);
          setFeedback(null);
          speakSmart(m.consigne);
          setLoading(false);
          return;
        }
        if (calibRoundsMonteeRef.current >= 4) {
          terminerCalibrage(jeuId, Math.min(gameMaxRung, calibCurrentRungRef.current));
          return;
        }
        const saut = CALIB_SAUTS_MONTEE[calibRoundsMonteeRef.current] ?? 6;
        calibCurrentRungRef.current = Math.min(gameMaxRung, calibCurrentRungRef.current + saut);
        const m = genererMancheBarres(calibCurrentRungRef.current, gameMaxRung);
        setManche(m);
        setConstruitBlocs(0);
        setFeedback(null);
        speakSmart(m.consigne);
        return;
      }

      // Phase de descente.
      calibRoundsDescenteRef.current += 1;
      if (isCorrect) {
        terminerCalibrage(jeuId, Math.min(gameMaxRung, calibCurrentRungRef.current));
        return;
      }
      if (calibRoundsDescenteRef.current >= 3) {
        terminerCalibrage(jeuId, Math.min(gameMaxRung, calibCurrentRungRef.current));
        return;
      }
      calibCurrentRungRef.current = Math.max(1, calibCurrentRungRef.current - 2);
      const m = genererMancheBarres(calibCurrentRungRef.current, gameMaxRung);
      setManche(m);
      setConstruitBlocs(0);
      setFeedback(null);
      speakSmart(m.consigne);
    }, 900);
  }

  useEffect(() => {
    (async () => {
      const { data: jeu } = await supabase.from('mini_jeux').select('id').eq('code', 'barres_luma').single();
      if (!jeu) return;
      setMiniJeuId(jeu.id);

      const { data: prog } = await supabase
        .from('progression')
        .select('palier_actuel')
        .eq('profil_id', profil.id)
        .eq('mini_jeu_id', jeu.id)
        .maybeSingle();

      if (!prog) {
        // Premier lancement : on lance le calibrage adaptatif plutot que
        // de partir directement sur le niveau scolaire par defaut.
        const base = Math.min(gameMaxRung, rungFromGradeAndPalier(profil.niveau_defaut, 1));
        calibCurrentRungRef.current = base;
        calibStepPhaseRef.current = 'montee';
        calibRoundsMonteeRef.current = 0;
        calibRoundsDescenteRef.current = 0;
        setCalibRoundIndex(0);
        setCalibPhase('calibrating');
        const m = genererMancheBarres(base, gameMaxRung);
        setManche(m);
        setConstruitBlocs(0);
        setFeedback(null);
        speakSmart(m.consigne);
        setLoading(false);
        return;
      }

      const startRung = Math.min(prog.palier_actuel, gameMaxRung);
      setRung(startRung);
      erreursRef.current = 0;
      setCalibPhase('play');
      nouvelleManche(startRung);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profil.id]);

  async function finishSession(wasEfficient) {
    if (!miniJeuId || finishedRef.current) return;
    finishedRef.current = true;
    const durationSeconds = Math.round((Date.now() - startedAt.current) / 1000);
    const precomputedRung = await computeStreakRung({
      profil, miniJeuId, currentRung: rung, wasPerfect: wasEfficient, maxRung: gameMaxRung,
    });
    const summary = await completeSession({
      profil, miniJeuId, currentRung: rung,
      erreursTotal: erreursRef.current,
      dureeSecondes: durationSeconds,
      totalRounds: 1,
      startedAt: startedAt.current,
      maxRung: gameMaxRung,
      precomputedRung,
    });
    setSessionSummary(summary);
    setSessionDone(true);
  }

  function proceedToNextActivity() {
    const newRung = sessionSummary?.newRung ?? rung;
    setSessionDone(false);
    finishedRef.current = false;
    erreursRef.current = 0;
    startedAt.current = Date.now();
    setRung(newRung);
    setLoading(true);
    nouvelleManche(newRung);
  }

  function handleComparaisonChoix(choix) {
    if (reponduComparaison) return;
    const isCorrect = choix === manche.bonneReponse;
    if (calibPhase === 'calibrating') {
      setReponduComparaison(true); // la manche va changer de toute facon, protege le temps du traitement
      speakSmart(isCorrect ? 'Bravo !' : "Ce n'est pas celle-là.");
      handleCalibrationResult(miniJeuId, isCorrect);
      return;
    }
    if (isCorrect) {
      setReponduComparaison(true); // protege la fenetre avant finishSession (sinon un tap en rafale pouvait fausser erreursRef juste avant qu'il ne soit lu)
      maybePlayMemo(memosConfig.current, 'bonne_reponse');
      speakSmart('Bravo !');
      setTimeout(() => finishSession(erreursRef.current === 0), 400);
    } else {
      // Pas de verrou ici : mauvaise reponse en jeu normal, l'enfant doit
      // pouvoir retenter tout de suite sur la meme manche.
      erreursRef.current += 1;
      maybePlayMemo(memosConfig.current, 'mauvaise_reponse');
      setFeedback('Regarde bien laquelle est la plus longue...');
      speakSmart("Ce n'est pas celle-là, réessaie !");
    }
  }

  function ajouter(valeur) {
    setConstruitBlocs((b) => Math.max(0, b + valeur));
  }

  function cibleActuelle() {
    if (manche.mode === 'complementRond') return manche.cible - manche.deja;
    if (manche.mode === 'toutEtPartie') return manche.cible;
    return manche.cible;
  }

  function validerConstruction() {
    if (reponduComparaison) return;
    const attendu = cibleActuelle();
    const isCorrect = construitBlocs === attendu;
    if (calibPhase === 'calibrating') {
      setReponduComparaison(true);
      speakSmart(isCorrect ? 'Bravo, le compte est bon !' : "Ce n'est pas tout à fait ça.");
      handleCalibrationResult(miniJeuId, isCorrect);
      return;
    }
    if (isCorrect) {
      setReponduComparaison(true);
      maybePlayMemo(memosConfig.current, 'bonne_reponse');
      speakSmart('Bravo, le compte est bon !');
      setTimeout(() => finishSession(erreursRef.current === 0), 400);
    } else {
      erreursRef.current += 1;
      maybePlayMemo(memosConfig.current, 'mauvaise_reponse');
      const diff = attendu - construitBlocs;
      const msg = diff > 0 ? `Il en manque encore ${diff} !` : `Il y en a ${-diff} de trop !`;
      setFeedback(msg);
      speakSmart(msg);
    }
  }

  if (sessionDone) {
    return (
      <SessionEndScreen
        profil={profil}
        summary={sessionSummary}
        navigation={navigation}
        onContinue={proceedToNextActivity}
      />
    );
  }

  if (loading || !manche) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.mossDeep} />
      </View>
    );
  }

  const grandNombre = manche.mode === 'complementRond' || manche.mode === 'toutEtPartie';

  return (
    <ScrollView contentContainerStyle={[styles.gameScreenScroll, { backgroundColor: '#EAF4E8' }]}>
      <View style={styles.topBar}>
        <Pressable onPress={() => navigation.goBack()}>
          <Text style={styles.back}>‹</Text>
        </Pressable>
        {calibPhase === 'calibrating' ? <TestNiveauPill /> : (
          <Text style={styles.gameTitle}>📏 Les Barres de Luma</Text>
        )}
        {calibPhase === 'play' && (
          <Pressable
            onPress={() => {
              Alert.alert(
                'Refaire le calibrage ?',
                "On va reposer quelques questions pour retrouver le bon niveau. C'est rapide !",
                [
                  { text: 'Annuler', style: 'cancel' },
                  {
                    text: 'Oui, on y va !',
                    onPress: () => {
                      const base = Math.min(gameMaxRung, rungFromGradeAndPalier(profil.niveau_defaut, 1));
                      calibCurrentRungRef.current = base;
                      calibStepPhaseRef.current = 'montee';
                      calibRoundsMonteeRef.current = 0;
                      calibRoundsDescenteRef.current = 0;
                      setCalibRoundIndex(0);
                      setCalibPhase('calibrating');
                      const m = genererMancheBarres(base, gameMaxRung);
                      setManche(m);
                      setConstruitBlocs(0);
                      setFeedback(null);
                      speakSmart(m.consigne);
                    },
                  },
                ]
              );
            }}
            hitSlop={10}
          >
            <Text style={{ fontSize: 20 }}>🔄</Text>
          </Pressable>
        )}
      </View>

      <NiveauBadge rung={rung} />
      {toastNiveau != null && <NiveauSuperieurToast rung={toastNiveau} />}

      {calibPhase === 'calibrating' && (
        <Text style={{ textAlign: 'center', color: colors.mossDeep, fontWeight: '700', marginBottom: 4 }}>
          Manche {calibRoundIndex + 1}
        </Text>
      )}

      <View style={styles.gameCharacter}>
        <BouncingWrap><Noisette size={48} /></BouncingWrap>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 16, paddingHorizontal: 16 }}>
        <Text style={{ flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '700', color: colors.ink }}>
          {manche.consigne}
        </Text>
        <Pressable onPress={() => speakSmart(manche.consigne)} hitSlop={8}>
          <Text style={{ fontSize: 18 }}>🎤</Text>
        </Pressable>
      </View>

      {feedback && (
        <Text style={{ textAlign: 'center', color: colors.mossDeep, fontWeight: '700', marginBottom: 10 }}>
          {feedback}
        </Text>
      )}

      {manche.mode === 'comparaison' && (
        <View style={{ paddingHorizontal: 20, gap: 24 }}>
          <Pressable onPress={() => handleComparaisonChoix('A')} style={styles.barresLumaRow}>
            <Text style={styles.barresLumaLabel}>A</Text>
            <BarreConcrete blocs={manche.barreA} couleur={BARRE_COULEURS[0]} />
          </Pressable>
          <Pressable onPress={() => handleComparaisonChoix('B')} style={styles.barresLumaRow}>
            <Text style={styles.barresLumaLabel}>B</Text>
            <BarreConcrete blocs={manche.barreB} couleur={BARRE_COULEURS[1]} />
          </Pressable>
        </View>
      )}

      {manche.mode === 'construction' && (
        <View style={{ paddingHorizontal: 20, alignItems: 'center' }}>
          <Text style={{ fontSize: 16, fontWeight: '700', color: colors.mossDeep, marginBottom: 8 }}>{construitBlocs}</Text>
          <BarreConcrete blocs={construitBlocs} couleur={BARRE_COULEURS[2]} />
        </View>
      )}

      {manche.mode === 'complementRond' && (
        <View style={{ paddingHorizontal: 20, alignItems: 'center', gap: 6 }}>
          <BarreAbstraite valeur={manche.deja} valeurMax={manche.cible} couleur={BARRE_COULEURS[3]} />
          {construitBlocs > 0 && <BarreAbstraite valeur={construitBlocs} valeurMax={manche.cible} couleur={BARRE_COULEURS[4]} />}
        </View>
      )}

      {manche.mode === 'toutEtPartie' && (
        <View style={{ paddingHorizontal: 20, alignItems: 'center', gap: 6 }}>
          <BarreAbstraite valeur={manche.tout} valeurMax={manche.tout} couleur={'#B8B0A6'} hauteur={30} />
          <BarreAbstraite valeur={manche.part1} valeurMax={manche.tout} couleur={BARRE_COULEURS[0]} />
          {construitBlocs > 0 && <BarreAbstraite valeur={construitBlocs} valeurMax={manche.tout} couleur={BARRE_COULEURS[4]} />}
        </View>
      )}

      {manche.mode !== 'comparaison' && (
        <>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 20, justifyContent: 'center', flexWrap: 'wrap' }}>
            <Pressable style={styles.button} onPress={() => ajouter(1)}>
              <Text style={styles.buttonText}>➕ 1</Text>
            </Pressable>
            <Pressable style={[styles.button, { backgroundColor: '#E0C9A6' }]} onPress={() => ajouter(-1)}>
              <Text style={styles.buttonText}>➖ 1</Text>
            </Pressable>
            {grandNombre && (
              <>
                <Pressable style={styles.button} onPress={() => ajouter(10)}>
                  <Text style={styles.buttonText}>➕ 10</Text>
                </Pressable>
                <Pressable style={[styles.button, { backgroundColor: '#E0C9A6' }]} onPress={() => ajouter(-10)}>
                  <Text style={styles.buttonText}>➖ 10</Text>
                </Pressable>
              </>
            )}
          </View>
          <Pressable style={[styles.button, { marginTop: 16, marginHorizontal: 60 }]} onPress={validerConstruction}>
            <Text style={styles.buttonText}>✅ C'est bon !</Text>
          </Pressable>
        </>
      )}
    </ScrollView>
  );
}

function PuzzleMoulinScreen({ route, navigation }) {
  const memosConfig = useRef(null);
  useEffect(() => { fetchMemosConfig(route.params.profil.famille_id).then((cfg) => { memosConfig.current = cfg; }); }, []);
  useEffect(() => { stopBgMusic(); }, []); // pas de musique pendant les jeux, pour la concentration

  const { profil } = route.params;
  const [loading, setLoading] = useState(true);
  const [miniJeuId, setMiniJeuId] = useState(null);
  const [rung, setRung] = useState(() => rungFromGradeAndPalier(profil.niveau_defaut, 1));
  const toastNiveau = useNiveauSuperieurDetector(rung, miniJeuId, profil.id);
  const [pieces, setPieces] = useState([]);
  const [nextExpected, setNextExpected] = useState(1);
  const [consigneActuelle, setConsigneActuelle] = useState("Touche les pièces dans l'ordre, du numéro 1 au dernier !");
  const [wrongFlash, setWrongFlash] = useState(null);
  const [sessionDone, setSessionDone] = useState(false);
  const [sessionSummary, setSessionSummary] = useState(null);
  const [reward] = useState(() => PUZZLE_REWARDS[Math.floor(Math.random() * PUZZLE_REWARDS.length)]);
  const errorsTotal = useRef(0);
  const totalPieces = useRef(6);
  const startedAt = useRef(Date.now());
  const nextRungRef = useRef(null);
  const gameMaxRung = rungFromGradeAndPalier('6e', 3); // retour de Thierry : plafond releve, cm2 etait atteint trop vite par certains enfants

  // Calibrage adaptatif : ici, une "manche" de calibrage est un puzzle
  // COMPLET (pas juste une piece), donc on reduit le nombre de manches
  // (3 montee max, 2 descente max) puisque chaque essai prend deja plus
  // de temps qu'un simple tap. Seules les erreurs comptent, jamais le temps.
  const [calibPhase, setCalibPhase] = useState('checking');
  const [calibRoundIndex, setCalibRoundIndex] = useState(0);
  const calibCurrentRungRef = useRef(1);
  const calibStepPhaseRef = useRef('montee');
  const calibRoundsMonteeRef = useRef(0);
  const calibRoundsDescenteRef = useRef(0);
  const CALIB_SAUTS_MONTEE = [3, 6, 6];

  const loadActivity = useCallback((currentRung) => {
    setLoading(true);
    const { palier } = gradeAndPalierFromRung(currentRung);
    const n = targetPiecesForPalier(palier);
    const modesDispo = puzzleModesDisponibles(currentRung);
    const mode = modesDispo[Math.floor(Math.random() * modesDispo.length)];

    let items = []; // { id: rang correct (1..N), display: ce qui est affiche sur la piece }
    let consigne = "Touche les pièces dans l'ordre, du numéro 1 au dernier !";

    if (mode === 'compte_sauts') {
      const pasOptions = currentRung >= rungFromGradeAndPalier('ce2', 1) ? [3, 4, 10] : [2, 5];
      const pas = pasOptions[Math.floor(Math.random() * pasOptions.length)];
      items = Array.from({ length: n }, (_, i) => ({ id: i + 1, display: String(pas + i * pas) }));
      consigne = `Touche les nombres dans l'ordre, en comptant de ${pas} en ${pas} !`;
    } else if (mode === 'suites_additives') {
      const pas = 3 + Math.floor(Math.random() * 7); // 3 a 9
      const depart = 3 + Math.floor(Math.random() * 10); // 3 a 12
      items = Array.from({ length: n }, (_, i) => ({ id: i + 1, display: String(depart + i * pas) }));
      consigne = `On part de ${depart} et on ajoute ${pas} à chaque fois. Trouve l'ordre !`;
    } else if (mode.startsWith('calcul_')) {
      const nbTermes = Math.min(n, 8); // au-dela, trouver 8+ resultats distincts devient difficile a generer
      const genererCalcul = () => {
        if (mode === 'calcul_addition') {
          const a = 1 + Math.floor(Math.random() * 20);
          const b = 1 + Math.floor(Math.random() * 20);
          return { display: `${a} + ${b}`, valeur: a + b };
        }
        if (mode === 'calcul_soustraction') {
          const a = 10 + Math.floor(Math.random() * 40);
          const b = 1 + Math.floor(Math.random() * (a - 1));
          return { display: `${a} - ${b}`, valeur: a - b };
        }
        if (mode === 'calcul_multiplication') {
          const a = 2 + Math.floor(Math.random() * 9);
          const b = 2 + Math.floor(Math.random() * 9);
          return { display: `${a} × ${b}`, valeur: a * b };
        }
        // Division : on part du resultat pour garantir une division exacte.
        if (mode === 'calcul_division') {
          const resultat = 2 + Math.floor(Math.random() * 10);
          const diviseur = 2 + Math.floor(Math.random() * 9);
          return { display: `${resultat * diviseur} ÷ ${diviseur}`, valeur: resultat };
        }
        // Palier 6e : calcul en deux etapes (priorite des operations) et
        // multiplication a deux chiffres - retour de Thierry, le contenu
        // ne montait plus en difficulte apres le CM2.
        const varianteAvancee = Math.random() < 0.5;
        if (varianteAvancee) {
          const a = 11 + Math.floor(Math.random() * 9); // 11 a 19
          const b = 3 + Math.floor(Math.random() * 8); // 3 a 10
          return { display: `${a} × ${b}`, valeur: a * b };
        }
        const x = 2 + Math.floor(Math.random() * 9);
        const y = 2 + Math.floor(Math.random() * 9);
        const z = 2 + Math.floor(Math.random() * 15);
        return { display: `${x} × ${y} + ${z}`, valeur: x * y + z };
      };
      const valeursVues = new Set();
      const calculs = [];
      let tentatives = 0;
      while (calculs.length < nbTermes && tentatives < 300) {
        tentatives += 1;
        const c = genererCalcul();
        if (valeursVues.has(c.valeur)) continue;
        valeursVues.add(c.valeur);
        calculs.push(c);
      }
      calculs.sort((a, b) => a.valeur - b.valeur);
      items = calculs.map((c, i) => ({ id: i + 1, display: c.display }));
      consigne = "Touche les calculs dans l'ordre, du plus petit résultat au plus grand !";
    } else if (mode === 'associations') {
      const longuesAutorisees = currentRung >= rungFromGradeAndPalier('ce2', 1);
      const candidats = PUZZLE_ASSOCIATIONS.filter((seq) => longuesAutorisees || seq.length <= 4);
      const seq = candidats[Math.floor(Math.random() * candidats.length)];
      items = seq.map((mot, i) => ({ id: i + 1, display: mot }));
      consigne = 'Touche les mots dans le bon ordre !';
    } else {
      // compte_1 : comportement d'origine, toujours disponible.
      items = Array.from({ length: n }, (_, i) => ({ id: i + 1, display: String(i + 1) }));
    }

    totalPieces.current = items.length;
    setPieces(shuffle(items));
    setNextExpected(1);
    setConsigneActuelle(consigne);
    speakSmart(consigne);
    setLoading(false);
  }, []);

  function terminerCalibrage(finalRung) {
    (async () => {
      try {
        await supabase.from('progression').upsert(
          {
            profil_id: profil.id,
            mini_jeu_id: miniJeuId,
            palier_actuel: finalRung,
            details: { streak: 0 },
            temps_reference_secondes: null,
            echecs_consecutifs: 0,
          },
          { onConflict: 'profil_id,mini_jeu_id' }
        );
      } catch (e) {
        // Non bloquant.
      }
    })();
    setRung(finalRung);
    errorsTotal.current = 0;
    setCalibPhase('play');
    loadActivity(finalRung);
  }

  function handleCalibrationResult(isCorrect) {
    setCalibRoundIndex((i) => i + 1);
    errorsTotal.current = 0;
    if (calibStepPhaseRef.current === 'montee') {
      calibRoundsMonteeRef.current += 1;
      if (!isCorrect) {
        calibStepPhaseRef.current = 'descente';
        calibCurrentRungRef.current = Math.max(1, calibCurrentRungRef.current - 3);
        loadActivity(calibCurrentRungRef.current);
        return;
      }
      if (calibRoundsMonteeRef.current >= 3) {
        terminerCalibrage(Math.min(gameMaxRung, calibCurrentRungRef.current));
        return;
      }
      const saut = CALIB_SAUTS_MONTEE[calibRoundsMonteeRef.current] ?? 6;
      calibCurrentRungRef.current = Math.min(gameMaxRung, calibCurrentRungRef.current + saut);
      loadActivity(calibCurrentRungRef.current);
      return;
    }

    calibRoundsDescenteRef.current += 1;
    if (isCorrect) {
      terminerCalibrage(Math.min(gameMaxRung, calibCurrentRungRef.current));
      return;
    }
    if (calibRoundsDescenteRef.current >= 2) {
      terminerCalibrage(Math.min(gameMaxRung, calibCurrentRungRef.current));
      return;
    }
    calibCurrentRungRef.current = Math.max(1, calibCurrentRungRef.current - 3);
    loadActivity(calibCurrentRungRef.current);
  }

  useEffect(() => {
    (async () => {
      const { data: jeu } = await supabase
        .from('mini_jeux')
        .select('id')
        .eq('code', 'puzzle_moulin')
        .single();
      if (!jeu) return;
      setMiniJeuId(jeu.id);

      const { data: prog } = await supabase
        .from('progression')
        .select('palier_actuel')
        .eq('profil_id', profil.id)
        .eq('mini_jeu_id', jeu.id)
        .maybeSingle();

      if (!prog) {
        const base = Math.min(gameMaxRung, rungFromGradeAndPalier(profil.niveau_defaut, 1));
        calibCurrentRungRef.current = base;
        calibStepPhaseRef.current = 'montee';
        calibRoundsMonteeRef.current = 0;
        calibRoundsDescenteRef.current = 0;
        setCalibRoundIndex(0);
        setCalibPhase('calibrating');
        loadActivity(base);
        return;
      }

      const startRung = Math.min(prog.palier_actuel, gameMaxRung);
      setRung(startRung);
      setCalibPhase('play');
      loadActivity(startRung);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profil.id]);

  async function finishSession() {
    if (!miniJeuId) return;
    const durationSeconds = Math.round((Date.now() - startedAt.current) / 1000);
    const tempsMoyenParManche = Math.round(durationSeconds / totalPieces.current);
    const precomputedRung = await computeStreakRung({
      profil, miniJeuId, currentRung: rung, wasPerfect: errorsTotal.current <= 1, maxRung: gameMaxRung,
      erreursTotal: errorsTotal.current, totalRounds: totalPieces.current, dureeMoyenneManche: tempsMoyenParManche,
    });
    const summary = await completeSession({
      profil, miniJeuId, currentRung: rung,
      erreursTotal: errorsTotal.current,
      dureeSecondes: durationSeconds,
      totalRounds: totalPieces.current,
      startedAt: startedAt.current,
      tempsMoyenParManche,
      maxRung: gameMaxRung,
      precomputedRung,
    });
    nextRungRef.current = precomputedRung.newRung;
    setSessionSummary(summary);
    setSessionDone(true);
  }

  function proceedToNextActivity() {
    const newRung = nextRungRef.current ?? rung;
    setSessionDone(false);
    errorsTotal.current = 0;
    startedAt.current = Date.now();
    setRung(newRung);
    loadActivity(newRung);
  }

  function onPiecePress(num) {
    if (num === nextExpected) {
      maybePlayMemo(memosConfig.current, 'bonne_reponse');
      const isLast = num === totalPieces.current;
      setNextExpected(num + 1);
      if (isLast) {
        if (calibPhase === 'calibrating') {
          const isCorrect = errorsTotal.current === 0;
          speakSmart(isCorrect ? 'Bravo, puzzle terminé !' : 'Bien joué, on continue !');
          setTimeout(() => handleCalibrationResult(isCorrect), 500);
        } else {
          setTimeout(finishSession, 500);
        }
      }
    } else if (calibPhase === 'calibrating') {
      errorsTotal.current += 1;
      setWrongFlash(num);
      setTimeout(() => setWrongFlash(null), 400);
    } else {
      errorsTotal.current += 1;
      maybePlayMemo(memosConfig.current, 'mauvaise_reponse');
      setWrongFlash(num);
      setTimeout(() => setWrongFlash(null), 400);
    }
  }

  if (sessionDone) {
    return (
      <SessionEndScreen
        profil={profil}
        summary={sessionSummary}
        navigation={navigation}
        onContinue={proceedToNextActivity}
      />
    );
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.mossDeep} />
      </View>
    );
  }

  const progress = Math.min(nextExpected - 1, totalPieces.current);

  return (
    <ScrollView contentContainerStyle={[styles.gameScreenScroll, { backgroundColor: themeBgForGame('puzzle_moulin') }]}>
      <View style={styles.topBar}>
        <Pressable onPress={() => navigation.goBack()}>
          <Text style={styles.back}>‹</Text>
        </Pressable>
        {calibPhase === 'calibrating' ? <TestNiveauPill /> : (
          <Text style={styles.gameTitle}>🧩 Le Puzzle du Moulin</Text>
        )}
        {calibPhase === 'play' && (
          <Pressable
            onPress={() => {
              Alert.alert(
                'Refaire le calibrage ?',
                "On va refaire quelques puzzles pour retrouver le bon niveau. C'est rapide !",
                [
                  { text: 'Annuler', style: 'cancel' },
                  {
                    text: 'Oui, on y va !',
                    onPress: () => {
                      const base = Math.min(gameMaxRung, rungFromGradeAndPalier(profil.niveau_defaut, 1));
                      calibCurrentRungRef.current = base;
                      calibStepPhaseRef.current = 'montee';
                      calibRoundsMonteeRef.current = 0;
                      calibRoundsDescenteRef.current = 0;
                      setCalibRoundIndex(0);
                      setCalibPhase('calibrating');
                      loadActivity(base);
                    },
                  },
                ]
              );
            }}
            hitSlop={10}
          >
            <Text style={{ fontSize: 20 }}>🔄</Text>
          </Pressable>
        )}
        <Text style={styles.roundLabel}>
          {calibPhase === 'calibrating' ? `Manche ${calibRoundIndex + 1}` : `${progress}/${totalPieces.current}`}
        </Text>
      </View>

      <NiveauBadge rung={rung} />
      {toastNiveau != null && <NiveauSuperieurToast rung={toastNiveau} />}

      <View style={styles.gameCharacter}>
        <BouncingWrap><Maestro size={44} /></BouncingWrap>
      </View>

      <View style={styles.promptZone}>
        <Text style={{ fontSize: 48, opacity: Math.max(0.15, progress / totalPieces.current) }}>{reward}</Text>
        <Text style={styles.promptText}>{consigneActuelle}</Text>
        <Pressable
          style={styles.listenButton}
          onPress={() => speakSmart(consigneActuelle)}
        >
          <Text style={styles.listenText}>🎤 Écouter</Text>
        </Pressable>
      </View>

      <View style={styles.puzzleGrid}>
        {pieces.map((item) => {
          const done = item.id < nextExpected;
          return (
            <Pressable
              key={item.id}
              style={[
                styles.puzzlePiece,
                done && styles.puzzlePieceDone,
                wrongFlash === item.id && styles.puzzlePieceWrong,
              ]}
              disabled={done}
              onPress={() => onPiecePress(item.id)}
            >
              <Text style={[styles.puzzlePieceText, { fontSize: done ? 28 : Math.max(15, 28 - Math.max(0, String(item.display).length - 3) * 1.8) }]} numberOfLines={2}>
                {done ? '✓' : item.display}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

// ============================================================
// La Frise du Temps — histoire : toucher des evenements dans le
// bon ordre chronologique. Nouvelle mecanique (basee sur de vraies
// dates plutot que des numeros arbitraires).
// ============================================================
function FriseTempsScreen({ route, navigation }) {
  const memosConfig = useRef(null);
  useEffect(() => { fetchMemosConfig(route.params.profil.famille_id).then((cfg) => { memosConfig.current = cfg; }); }, []);
  useEffect(() => { stopBgMusic(); }, []); // pas de musique pendant les jeux, pour la concentration

  const { profil } = route.params;
  const [loading, setLoading] = useState(true);
  const [miniJeuId, setMiniJeuId] = useState(null);
  const [rung, setRung] = useState(() => rungFromGradeAndPalier(profil.niveau_defaut, 1));
  const toastNiveau = useNiveauSuperieurDetector(rung, miniJeuId, profil.id);
  const [evenements, setEvenements] = useState([]);
  const [correctOrder, setCorrectOrder] = useState([]);
  const [nextExpectedIndex, setNextExpectedIndex] = useState(0);
  const [wrongFlash, setWrongFlash] = useState(null);
  const [sessionDone, setSessionDone] = useState(false);
  const [sessionSummary, setSessionSummary] = useState(null);
  const errorsTotal = useRef(0);
  const startedAt = useRef(Date.now());
  const nextRungRef = useRef(null);
  const gameMaxRung = rungFromGradeAndPalier('6e', 3); // retour de Thierry : plafond releve, cm2 etait atteint trop vite par certains enfants

  // Calibrage adaptatif : chaque frise complete (tous les evenements
  // ordonnes sans aucune erreur) compte comme une "manche" reussie.
  // Seules les erreurs determinent la montee/descente, jamais le temps.
  const [calibPhase, setCalibPhase] = useState('checking');
  const [calibRoundIndex, setCalibRoundIndex] = useState(0);
  const calibCurrentRungRef = useRef(1);
  const calibStepPhaseRef = useRef('montee');
  const calibRoundsMonteeRef = useRef(0);
  const calibRoundsDescenteRef = useRef(0);
  const calibErrorsRef = useRef(0);
  const CALIB_SAUTS_MONTEE = [2, 4, 6, 6];

  const loadActivity = useCallback(async (jeuId, currentRung) => {
    setLoading(true);
    const { niveau, palier } = gradeAndPalierFromRung(currentRung);
    const { data: rows } = await supabase
      .from('contenu_mini_jeu')
      .select('donnees')
      .eq('mini_jeu_id', jeuId)
      .eq('niveau', niveau)
      .eq('palier', palier)
      .eq('actif', true);

    const pool = rows ?? [];
    const pick = pool.length > 0 ? pool[Math.floor(Math.random() * pool.length)] : null;
    const evts = pick?.donnees?.evenements ?? [];
    const sorted = [...evts].sort((a, b) => a.annee - b.annee).map((e) => e.nom);
    setCorrectOrder(sorted);
    setEvenements(shuffle(evts));
    setNextExpectedIndex(0);
    speakSmart("Touche les événements dans l'ordre, du plus ancien au plus récent !");
    setLoading(false);
  }, []);

  function terminerCalibrage(jeuId, finalRung) {
    (async () => {
      try {
        await supabase.from('progression').upsert(
          {
            profil_id: profil.id,
            mini_jeu_id: jeuId,
            palier_actuel: finalRung,
            details: { streak: 0 },
            temps_reference_secondes: null,
            echecs_consecutifs: 0,
          },
          { onConflict: 'profil_id,mini_jeu_id' }
        );
      } catch (e) {
        // Non bloquant.
      }
    })();
    setRung(finalRung);
    errorsTotal.current = 0;
    setCalibPhase('play');
    loadActivity(jeuId, finalRung);
  }

  function handleCalibrationResult(jeuId, isCorrect) {
    setCalibRoundIndex((i) => i + 1);
    calibErrorsRef.current = 0;
    if (calibStepPhaseRef.current === 'montee') {
      calibRoundsMonteeRef.current += 1;
      if (!isCorrect) {
        calibStepPhaseRef.current = 'descente';
        calibCurrentRungRef.current = Math.max(1, calibCurrentRungRef.current - 2);
        loadActivity(jeuId, calibCurrentRungRef.current);
        return;
      }
      if (calibRoundsMonteeRef.current >= 4) {
        terminerCalibrage(jeuId, Math.min(gameMaxRung, calibCurrentRungRef.current));
        return;
      }
      const saut = CALIB_SAUTS_MONTEE[calibRoundsMonteeRef.current] ?? 6;
      calibCurrentRungRef.current = Math.min(gameMaxRung, calibCurrentRungRef.current + saut);
      loadActivity(jeuId, calibCurrentRungRef.current);
      return;
    }

    calibRoundsDescenteRef.current += 1;
    if (isCorrect) {
      terminerCalibrage(jeuId, Math.min(gameMaxRung, calibCurrentRungRef.current));
      return;
    }
    if (calibRoundsDescenteRef.current >= 3) {
      terminerCalibrage(jeuId, Math.min(gameMaxRung, calibCurrentRungRef.current));
      return;
    }
    calibCurrentRungRef.current = Math.max(1, calibCurrentRungRef.current - 2);
    loadActivity(jeuId, calibCurrentRungRef.current);
  }

  useEffect(() => {
    (async () => {
      const { data: jeu } = await supabase.from('mini_jeux').select('id').eq('code', 'frise_temps').single();
      if (!jeu) return;
      setMiniJeuId(jeu.id);

      const { data: prog } = await supabase
        .from('progression')
        .select('palier_actuel')
        .eq('profil_id', profil.id)
        .eq('mini_jeu_id', jeu.id)
        .maybeSingle();

      if (!prog) {
        const base = Math.min(gameMaxRung, rungFromGradeAndPalier(profil.niveau_defaut, 1));
        calibCurrentRungRef.current = base;
        calibStepPhaseRef.current = 'montee';
        calibRoundsMonteeRef.current = 0;
        calibRoundsDescenteRef.current = 0;
        calibErrorsRef.current = 0;
        setCalibRoundIndex(0);
        setCalibPhase('calibrating');
        loadActivity(jeu.id, base);
        return;
      }

      const startRung = Math.min(prog.palier_actuel, gameMaxRung);
      setRung(startRung);
      setCalibPhase('play');
      loadActivity(jeu.id, startRung);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profil.id]);

  async function finishSession() {
    if (!miniJeuId) return;
    const durationSeconds = Math.round((Date.now() - startedAt.current) / 1000);
    const tempsMoyenParManche = Math.round(durationSeconds / evenements.length);
    const precomputedRung = await computeStreakRung({
      profil, miniJeuId, currentRung: rung, wasPerfect: errorsTotal.current <= 1, maxRung: gameMaxRung,
      erreursTotal: errorsTotal.current, totalRounds: evenements.length, dureeMoyenneManche: tempsMoyenParManche,
    });
    const summary = await completeSession({
      profil, miniJeuId, currentRung: rung,
      erreursTotal: errorsTotal.current,
      dureeSecondes: durationSeconds,
      totalRounds: evenements.length,
      startedAt: startedAt.current,
      tempsMoyenParManche,
      maxRung: gameMaxRung,
      precomputedRung,
    });
    nextRungRef.current = precomputedRung.newRung;
    setSessionSummary(summary);
    setSessionDone(true);
  }

  function proceedToNextActivity() {
    const newRung = nextRungRef.current ?? rung;
    setSessionDone(false);
    errorsTotal.current = 0;
    startedAt.current = Date.now();
    setRung(newRung);
    loadActivity(miniJeuId, newRung);
  }

  function onEventPress(nom) {
    if (nom === correctOrder[nextExpectedIndex]) {
      maybePlayMemo(memosConfig.current, 'bonne_reponse');
      const isLast = nextExpectedIndex === correctOrder.length - 1;
      setNextExpectedIndex((i) => i + 1);
      if (isLast) {
        if (calibPhase === 'calibrating') {
          const isCorrect = calibErrorsRef.current === 0;
          speakSmart(isCorrect ? 'Bravo, frise parfaite !' : 'Bien joué, on continue !');
          setTimeout(() => handleCalibrationResult(miniJeuId, isCorrect), 500);
        } else {
          setTimeout(finishSession, 500);
        }
      }
    } else if (calibPhase === 'calibrating') {
      calibErrorsRef.current += 1;
      setWrongFlash(nom);
      setTimeout(() => setWrongFlash(null), 400);
    } else {
      errorsTotal.current += 1;
      maybePlayMemo(memosConfig.current, 'mauvaise_reponse');
      setWrongFlash(nom);
      setTimeout(() => setWrongFlash(null), 400);
    }
  }

  if (sessionDone) {
    return (
      <SessionEndScreen
        profil={profil}
        summary={sessionSummary}
        navigation={navigation}
        onContinue={proceedToNextActivity}
      />
    );
  }

  if (loading || evenements.length === 0) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.mossDeep} />
      </View>
    );
  }

  const progress = Math.min(nextExpectedIndex, correctOrder.length);

  return (
    <ScrollView contentContainerStyle={[styles.gameScreenScroll, { backgroundColor: themeBgForGame('frise_temps') }]}>
      <View style={styles.topBar}>
        <Pressable onPress={() => navigation.goBack()}>
          <Text style={styles.back}>‹</Text>
        </Pressable>
        {calibPhase === 'calibrating' ? <TestNiveauPill /> : (
          <Text style={styles.gameTitle}>📜 La Frise du Temps</Text>
        )}
        {calibPhase === 'play' && (
          <Pressable
            onPress={() => {
              Alert.alert(
                'Refaire le calibrage ?',
                "On va reposer quelques questions pour retrouver le bon niveau. C'est rapide !",
                [
                  { text: 'Annuler', style: 'cancel' },
                  {
                    text: 'Oui, on y va !',
                    onPress: () => {
                      const base = Math.min(gameMaxRung, rungFromGradeAndPalier(profil.niveau_defaut, 1));
                      calibCurrentRungRef.current = base;
                      calibStepPhaseRef.current = 'montee';
                      calibRoundsMonteeRef.current = 0;
                      calibRoundsDescenteRef.current = 0;
                      calibErrorsRef.current = 0;
                      setCalibRoundIndex(0);
                      setCalibPhase('calibrating');
                      loadActivity(miniJeuId, base);
                    },
                  },
                ]
              );
            }}
            hitSlop={10}
          >
            <Text style={{ fontSize: 20 }}>🔄</Text>
          </Pressable>
        )}
        <Text style={styles.roundLabel}>
          {calibPhase === 'calibrating' ? `Manche ${calibRoundIndex + 1}` : `${progress}/${correctOrder.length}`}
        </Text>
      </View>

      <NiveauBadge rung={rung} />
      {toastNiveau != null && <NiveauSuperieurToast rung={toastNiveau} />}

      <View style={styles.gameCharacter}>
        <BouncingWrap><Noisette size={44} /></BouncingWrap>
      </View>

      <View style={styles.promptZone}>
        <Text style={styles.promptText}>Touche les événements du plus ancien au plus récent !</Text>
        <Pressable
          style={styles.listenButton}
          onPress={() => speakSmart("Touche les événements dans l'ordre, du plus ancien au plus récent !")}
        >
          <Text style={styles.listenText}>🎤 Écouter</Text>
        </Pressable>
      </View>

      <View style={styles.friseTrack}>
        {Array.from({ length: correctOrder.length }).map((_, i) => (
          <View key={i} style={[styles.friseDot, i < nextExpectedIndex && styles.friseDotDone]} />
        ))}
      </View>

      <View style={styles.friseGrid}>
        {evenements.map((evt) => {
          const doneIndex = correctOrder.indexOf(evt.nom);
          const done = doneIndex !== -1 && doneIndex < nextExpectedIndex;
          return (
            <Pressable
              key={evt.nom}
              style={[
                styles.friseEvent,
                done && styles.friseEventDone,
                wrongFlash === evt.nom && styles.friseEventWrong,
              ]}
              disabled={done}
              onPress={() => onEventPress(evt.nom)}
            >
              <Text style={styles.friseEventIcon}>{evt.icon}</Text>
              <Text style={styles.friseEventText} numberOfLines={2} adjustsFontSizeToFit>
                {evt.nom}
              </Text>
              <Pressable
                style={styles.friseEventListenBtn}
                onPress={() => speakSmart(evt.nom)}
                hitSlop={8}
              >
                <Text style={{ fontSize: 11 }}>🎤</Text>
              </Pressable>
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}


function PommesDeLumaScreen({ route, navigation }) {
  return (
    <CalibratedChoiceGame
      route={route}
      navigation={navigation}
      jeuCode="pommes_de_luma"
      Character={Luma}
      jeuTitre="🍎 Les Pommes de Luma"
      buildPrompt={buildLumaPrompt}
    />
  );
}

// ============================================================
// Écran parent : gestion des récompenses
// ============================================================
// ============================================================
// Le Mémory des Étoiles — mécanique différente : retourner des
// cartes pour retrouver les paires emoji / mot.
// ============================================================
function shuffleCards(paires) {
  const cards = [];
  paires.forEach((p, i) => {
    cards.push({ key: `${i}-emoji`, pairId: i, type: 'emoji', value: p.emoji });
    cards.push({ key: `${i}-mot`, pairId: i, type: 'mot', value: p.mot });
  });
  return shuffle(cards);
}

function MemoryScreen({ route, navigation }) {
  const memosConfig = useRef(null);
  useEffect(() => { fetchMemosConfig(route.params.profil.famille_id).then((cfg) => { memosConfig.current = cfg; }); }, []);
  useEffect(() => { stopBgMusic(); }, []); // pas de musique pendant les jeux, pour la concentration

  const { profil } = route.params;
  const [loading, setLoading] = useState(true);
  const [miniJeuId, setMiniJeuId] = useState(null);
  const [rung, setRung] = useState(() => rungFromGradeAndPalier(profil.niveau_defaut, 1));
  const toastNiveau = useNiveauSuperieurDetector(rung, miniJeuId, profil.id);
  const [cards, setCards] = useState([]);
  const [flipped, setFlipped] = useState([]);
  const [matched, setMatched] = useState([]);
  const [busy, setBusy] = useState(false);
  const [sessionDone, setSessionDone] = useState(false);
  const [sessionSummary, setSessionSummary] = useState(null);
  const errorsTotal = useRef(0);
  const startedAt = useRef(Date.now());

  // Calibrage adaptatif : reutilise le compteur d'errorsTotal deja
  // present dans le code, mais UNIQUEMENT pour cette decision de
  // calibrage - la philosophie du jeu normal reste inchangee (on ne
  // penalise jamais les erreurs en jeu normal, chercher une paire de
  // memoire implique naturellement des essais). Une "manche" de calibrage
  // est une grille complete (pas juste une paire), donc 3 montee max, 2
  // descente max.
  const [calibPhase, setCalibPhase] = useState('checking');
  const [calibRoundIndex, setCalibRoundIndex] = useState(0);
  const calibCurrentRungRef = useRef(1);
  const calibStepPhaseRef = useRef('montee');
  const calibRoundsMonteeRef = useRef(0);
  const calibRoundsDescenteRef = useRef(0);
  const CALIB_SAUTS_MONTEE = [3, 6, 6];
  const calibMiniJeuIdRef = useRef(null);

  async function chargerGrilleCalibrage(jeuId, currentRung) {
    setLoading(true);
    const { niveau, palier } = gradeAndPalierFromRung(currentRung);
    const { data } = await supabase
      .from('contenu_mini_jeu')
      .select('id, donnees')
      .eq('mini_jeu_id', jeuId)
      .eq('niveau', niveau)
      .eq('palier', palier)
      .eq('actif', true)
      .limit(10);
    const pick = (data ?? [])[Math.floor(Math.random() * (data?.length ?? 1))];
    if (pick) {
      setCards(shuffleCards(pick.donnees.paires));
      speakSmart('Trouve les paires !');
    }
    errorsTotal.current = 0;
    setMatched([]);
    setFlipped([]);
    setLoading(false);
  }

  function terminerCalibrageMemoire(finalRung) {
    (async () => {
      try {
        await supabase.from('progression').upsert(
          {
            profil_id: profil.id,
            mini_jeu_id: calibMiniJeuIdRef.current,
            palier_actuel: finalRung,
            details: { streak: 0 },
            temps_reference_secondes: null,
            echecs_consecutifs: 0,
          },
          { onConflict: 'profil_id,mini_jeu_id' }
        );
      } catch (e) {
        // Non bloquant.
      }
    })();
    setRung(finalRung);
    setCalibPhase('play');
    chargerGrilleCalibrage(calibMiniJeuIdRef.current, finalRung);
  }

  function handleCalibrationResultMemoire(isCorrect) {
    setCalibRoundIndex((i) => i + 1);
    if (calibStepPhaseRef.current === 'montee') {
      calibRoundsMonteeRef.current += 1;
      if (!isCorrect) {
        calibStepPhaseRef.current = 'descente';
        calibCurrentRungRef.current = Math.max(1, calibCurrentRungRef.current - 3);
        chargerGrilleCalibrage(calibMiniJeuIdRef.current, calibCurrentRungRef.current);
        return;
      }
      if (calibRoundsMonteeRef.current >= 3) {
        terminerCalibrageMemoire(Math.min(MAX_CONTENT_RUNG, calibCurrentRungRef.current));
        return;
      }
      const saut = CALIB_SAUTS_MONTEE[calibRoundsMonteeRef.current] ?? 6;
      calibCurrentRungRef.current = Math.min(MAX_CONTENT_RUNG, calibCurrentRungRef.current + saut);
      chargerGrilleCalibrage(calibMiniJeuIdRef.current, calibCurrentRungRef.current);
      return;
    }

    calibRoundsDescenteRef.current += 1;
    if (isCorrect) {
      terminerCalibrageMemoire(Math.min(MAX_CONTENT_RUNG, calibCurrentRungRef.current));
      return;
    }
    if (calibRoundsDescenteRef.current >= 2) {
      terminerCalibrageMemoire(Math.min(MAX_CONTENT_RUNG, calibCurrentRungRef.current));
      return;
    }
    calibCurrentRungRef.current = Math.max(1, calibCurrentRungRef.current - 3);
    chargerGrilleCalibrage(calibMiniJeuIdRef.current, calibCurrentRungRef.current);
  }

  useEffect(() => {
    (async () => {
      const { data: jeu } = await supabase
        .from('mini_jeux')
        .select('id')
        .eq('code', 'memoire_etoiles')
        .single();
      if (!jeu) return;
      setMiniJeuId(jeu.id);
      calibMiniJeuIdRef.current = jeu.id;

      const { data: prog } = await supabase
        .from('progression')
        .select('palier_actuel')
        .eq('profil_id', profil.id)
        .eq('mini_jeu_id', jeu.id)
        .maybeSingle();

      if (!prog) {
        const base = Math.min(MAX_CONTENT_RUNG, rungFromGradeAndPalier(profil.niveau_defaut, 1));
        calibCurrentRungRef.current = base;
        calibStepPhaseRef.current = 'montee';
        calibRoundsMonteeRef.current = 0;
        calibRoundsDescenteRef.current = 0;
        setCalibRoundIndex(0);
        setCalibPhase('calibrating');
        await chargerGrilleCalibrage(jeu.id, base);
        return;
      }

      const startRung = Math.min(prog.palier_actuel, MAX_CONTENT_RUNG);
      setRung(startRung);
      setCalibPhase('play');
      const { niveau, palier } = gradeAndPalierFromRung(startRung);

      const { data } = await supabase
        .from('contenu_mini_jeu')
        .select('id, donnees')
        .eq('mini_jeu_id', jeu.id)
        .eq('niveau', niveau)
        .eq('palier', palier)
        .eq('actif', true)
        .limit(10);

      const pick = (data ?? [])[Math.floor(Math.random() * (data?.length ?? 1))];
      if (pick) {
        setCards(shuffleCards(pick.donnees.paires));
        speakSmart('Trouve les paires !');
      }
      setLoading(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profil.id]);

  async function finishSession() {
    if (!miniJeuId) return;
    const durationSeconds = Math.round((Date.now() - startedAt.current) / 1000);
    // Mecanique dediee a ce jeu : on ne compte JAMAIS les erreurs (se tromper
    // en cherchant une paire fait partie du jeu). Seule la reussite complete
    // de la grille compte ; apres 2 reussites d'affilee, on monte de niveau.
    const precomputedRung = await computeStreakRung({
      profil, miniJeuId, currentRung: rung, wasPerfect: true, maxRung: MAX_CONTENT_RUNG,
    });
    const summary = await completeSession({
      profil, miniJeuId, currentRung: rung,
      erreursTotal: errorsTotal.current,
      dureeSecondes: durationSeconds,
      totalRounds: cards.length / 2,
      startedAt: startedAt.current,
      maxRung: MAX_CONTENT_RUNG,
      precomputedRung,
    });
    setSessionSummary(summary);
    setSessionDone(true);
  }

  function onCardPress(index) {
    if (busy) return;
    if (flipped.includes(index)) return;
    if (matched.includes(cards[index].pairId)) return;

    const card = cards[index];
    if (card.type === 'mot') {
      speakSmart(card.value);
    }

    const nextFlipped = [...flipped, index];
    setFlipped(nextFlipped);

    if (nextFlipped.length === 2) {
      setBusy(true);
      const [i1, i2] = nextFlipped;
      const isMatch = cards[i1].pairId === cards[i2].pairId;

      setTimeout(async () => {
        if (isMatch) {
          maybePlayMemo(memosConfig.current, 'bonne_reponse');
          const newMatched = [...matched, cards[i1].pairId];
          setMatched(newMatched);
          setFlipped([]);
          setBusy(false);
          if (newMatched.length === cards.length / 2) {
            if (calibPhase === 'calibrating') {
              const isCorrect = errorsTotal.current === 0;
              speakSmart(isCorrect ? 'Bravo, toutes les paires trouvées !' : 'Bien joué, on continue !');
              setTimeout(() => handleCalibrationResultMemoire(isCorrect), 500);
            } else {
              await finishSession();
            }
          }
        } else {
          errorsTotal.current += 1;
          maybePlayMemo(memosConfig.current, 'mauvaise_reponse');
          setFlipped([]);
          setBusy(false);
        }
      }, 900);
    }
  }

  async function proceedToNextRound() {
    setSessionDone(false);
    setMatched([]);
    setFlipped([]);
    setLoading(true);
    const { niveau, palier } = gradeAndPalierFromRung(sessionSummary.newRung);
    setRung(sessionSummary.newRung);
    const { data } = await supabase
      .from('contenu_mini_jeu')
      .select('id, donnees')
      .eq('mini_jeu_id', miniJeuId)
      .eq('niveau', niveau)
      .eq('palier', palier)
      .eq('actif', true)
      .limit(10);
    const pick = (data ?? [])[Math.floor(Math.random() * (data?.length ?? 1))];
    if (pick) {
      setCards(shuffleCards(pick.donnees.paires));
      speakSmart('Trouve les paires !');
    }
    startedAt.current = Date.now();
    setLoading(false);
  }

  if (sessionDone) {
    return (
      <SessionEndScreen
        profil={profil}
        summary={sessionSummary}
        navigation={navigation}
        timeUp={false}
        onContinue={proceedToNextRound}
      />
    );
  }

  if (loading || cards.length === 0) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.mossDeep} />
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={[styles.gameScreenScroll, { backgroundColor: themeBgForGame('memoire_etoiles') }]}>
      <View style={styles.topBar}>
        <Pressable onPress={() => navigation.goBack()}>
          <Text style={styles.back}>‹</Text>
        </Pressable>
        {calibPhase === 'calibrating' ? <TestNiveauPill /> : (
          <Text style={styles.gameTitle}>⭐ Le Mémory des Étoiles</Text>
        )}
        {calibPhase === 'play' && (
          <Pressable
            onPress={() => {
              Alert.alert(
                'Refaire le calibrage ?',
                "On va refaire quelques grilles pour retrouver le bon niveau. C'est rapide !",
                [
                  { text: 'Annuler', style: 'cancel' },
                  {
                    text: 'Oui, on y va !',
                    onPress: () => {
                      const base = Math.min(MAX_CONTENT_RUNG, rungFromGradeAndPalier(profil.niveau_defaut, 1));
                      calibCurrentRungRef.current = base;
                      calibStepPhaseRef.current = 'montee';
                      calibRoundsMonteeRef.current = 0;
                      calibRoundsDescenteRef.current = 0;
                      setCalibRoundIndex(0);
                      setCalibPhase('calibrating');
                      chargerGrilleCalibrage(calibMiniJeuIdRef.current, base);
                    },
                  },
                ]
              );
            }}
            hitSlop={10}
          >
            <Text style={{ fontSize: 20 }}>🔄</Text>
          </Pressable>
        )}
        <Text style={styles.roundLabel}>
          {calibPhase === 'calibrating' ? `Manche ${calibRoundIndex + 1}` : `${matched.length}/${cards.length / 2}`}
        </Text>
      </View>

      <NiveauBadge rung={rung} />
      {toastNiveau != null && <NiveauSuperieurToast rung={toastNiveau} />}

      <View style={styles.gameCharacter}>
        <BouncingWrap><Noisette size={44} /></BouncingWrap>
      </View>

      <View style={styles.memoryGrid}>
        {cards.map((card, index) => {
          const isFlipped = flipped.includes(index) || matched.includes(card.pairId);
          return (
            <Pressable
              key={card.key}
              style={[styles.memoryCard, isFlipped && styles.memoryCardFlipped]}
              onPress={() => onCardPress(index)}
              disabled={isFlipped}
            >
              <Text style={card.type === 'emoji' ? styles.memoryEmoji : styles.memoryWord}>
                {isFlipped ? card.value : '🌟'}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

// ============================================================
// Le Coffre aux Souvenirs — mecanique differente : observer une
// sequence de couleurs qui s'allument, puis la reproduire de
// memoire. La sequence grandit a chaque reussite.
// ============================================================
const SIMON_COLORS = [
  { name: 'Rouge', color: '#E5533D' },
  { name: 'Bleu', color: '#4FA8DB' },
  { name: 'Vert', color: '#7CB342' },
  { name: 'Jaune', color: '#F5C518' },
];

function targetLengthForRung(rung, maxRung = MAX_CONTENT_RUNG) {
  // Longueur de sequence continue selon le VRAI niveau (pas seulement le
  // palier 1-3 qui se repetait identique a chaque niveau scolaire) -
  // retour de Thierry : la sequence plafonnait a 8 des le premier palier
  // 3 rencontre, quel que soit le niveau scolaire ensuite.
  const ratio = Math.max(0, Math.min(1, (rung - 1) / Math.max(1, maxRung - 1)));
  return Math.max(3, Math.round(4 + ratio * 10)); // 4 au debut -> 14 au maximum
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function CoffreSouvenirsScreen({ route, navigation }) {
  const memosConfig = useRef(null);
  useEffect(() => { fetchMemosConfig(route.params.profil.famille_id).then((cfg) => { memosConfig.current = cfg; }); }, []);
  useEffect(() => { stopBgMusic(); }, []); // pas de musique pendant les jeux, pour la concentration

  const { profil } = route.params;
  const [loading, setLoading] = useState(true);
  const [miniJeuId, setMiniJeuId] = useState(null);
  const [rung, setRung] = useState(() => rungFromGradeAndPalier(profil.niveau_defaut, 1));
  const toastNiveau = useNiveauSuperieurDetector(rung, miniJeuId, profil.id);
  const [sequence, setSequence] = useState([]);
  const [phase, setPhase] = useState('watching'); // 'watching' | 'repeating'
  const [activeIndex, setActiveIndex] = useState(null);
  const [userIndex, setUserIndex] = useState(0);
  const [sessionDone, setSessionDone] = useState(false);
  const [sessionSummary, setSessionSummary] = useState(null);
  const errorsTotal = useRef(0);
  const retries = useRef(0);
  const jugementEnCoursRef = useRef(false); // bloque les taps en rafale pendant qu'une erreur est en train d'etre traitee (avant la relecture de la sequence)
  const startedAt = useRef(Date.now());
  const targetLength = useRef(4);

  // Calibrage adaptatif : une "manche" de calibrage est une sequence
  // complete jusqu'a la longueur cible (pas juste une couleur), donc on
  // reduit le nombre de manches (3 montee max, 2 descente max). Seules les
  // erreurs comptent, jamais le temps.
  const [calibPhase, setCalibPhase] = useState('checking');
  const [calibRoundIndex, setCalibRoundIndex] = useState(0);
  const calibCurrentRungRef = useRef(1);
  const calibStepPhaseRef = useRef('montee');
  const calibRoundsMonteeRef = useRef(0);
  const calibRoundsDescenteRef = useRef(0);
  const CALIB_SAUTS_MONTEE = [3, 6, 6];
  const gameMaxRung = rungFromGradeAndPalier('6e', 3); // retour de Thierry : plafond releve, cm2 etait atteint trop vite par certains enfants

  async function playSequence(seq) {
    jugementEnCoursRef.current = false;
    setPhase('watching');
    await speakSmart(seq.length === 1 ? 'Regarde bien.' : 'Regarde encore.');
    await wait(300);
    for (let i = 0; i < seq.length; i += 1) {
      setActiveIndex(seq[i]);
      await wait(550);
      setActiveIndex(null);
      await wait(250);
    }
    setUserIndex(0);
    setPhase('repeating');
  }

  function startNewSequence(base) {
    const next = [...base, Math.floor(Math.random() * SIMON_COLORS.length)];
    setSequence(next);
    playSequence(next);
  }

  useEffect(() => {
    (async () => {
      const { data: jeu } = await supabase
        .from('mini_jeux')
        .select('id')
        .eq('code', 'coffre_souvenirs')
        .single();
      if (!jeu) return;
      setMiniJeuId(jeu.id);

      const { data: prog } = await supabase
        .from('progression')
        .select('palier_actuel')
        .eq('profil_id', profil.id)
        .eq('mini_jeu_id', jeu.id)
        .maybeSingle();

      if (!prog) {
        const base = Math.min(gameMaxRung, rungFromGradeAndPalier(profil.niveau_defaut, 1));
        calibCurrentRungRef.current = base;
        calibStepPhaseRef.current = 'montee';
        calibRoundsMonteeRef.current = 0;
        calibRoundsDescenteRef.current = 0;
        setCalibRoundIndex(0);
        setCalibPhase('calibrating');
        targetLength.current = targetLengthForRung(base, gameMaxRung);
        setLoading(false);
        startNewSequence([]);
        return;
      }

      const startRung = Math.min(prog.palier_actuel, gameMaxRung);
      setRung(startRung);
      setCalibPhase('play');
      targetLength.current = targetLengthForRung(startRung, gameMaxRung);
      setLoading(false);
      startNewSequence([]);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profil.id]);

  function terminerCalibrage(finalRung) {
    (async () => {
      try {
        await supabase.from('progression').upsert(
          {
            profil_id: profil.id,
            mini_jeu_id: miniJeuId,
            palier_actuel: finalRung,
            details: { streak: 0 },
            temps_reference_secondes: null,
            echecs_consecutifs: 0,
          },
          { onConflict: 'profil_id,mini_jeu_id' }
        );
      } catch (e) {
        // Non bloquant.
      }
    })();
    setRung(finalRung);
    errorsTotal.current = 0;
    retries.current = 0;
    setCalibPhase('play');
    targetLength.current = targetLengthForRung(finalRung, gameMaxRung);
    startNewSequence([]);
  }

  function handleCalibrationResult(isCorrect) {
    setCalibRoundIndex((i) => i + 1);
    errorsTotal.current = 0;
    retries.current = 0;
    if (calibStepPhaseRef.current === 'montee') {
      calibRoundsMonteeRef.current += 1;
      if (!isCorrect) {
        calibStepPhaseRef.current = 'descente';
        calibCurrentRungRef.current = Math.max(1, calibCurrentRungRef.current - 3);
        targetLength.current = targetLengthForRung(calibCurrentRungRef.current, gameMaxRung);
        startNewSequence([]);
        return;
      }
      if (calibRoundsMonteeRef.current >= 3) {
        terminerCalibrage(Math.min(gameMaxRung, calibCurrentRungRef.current));
        return;
      }
      const saut = CALIB_SAUTS_MONTEE[calibRoundsMonteeRef.current] ?? 6;
      calibCurrentRungRef.current = Math.min(gameMaxRung, calibCurrentRungRef.current + saut);
      targetLength.current = targetLengthForRung(calibCurrentRungRef.current, gameMaxRung);
      startNewSequence([]);
      return;
    }

    calibRoundsDescenteRef.current += 1;
    if (isCorrect) {
      terminerCalibrage(Math.min(gameMaxRung, calibCurrentRungRef.current));
      return;
    }
    if (calibRoundsDescenteRef.current >= 2) {
      terminerCalibrage(Math.min(gameMaxRung, calibCurrentRungRef.current));
      return;
    }
    calibCurrentRungRef.current = Math.max(1, calibCurrentRungRef.current - 3);
    targetLength.current = targetLengthForRung(calibCurrentRungRef.current, gameMaxRung);
    startNewSequence([]);
  }

  async function finishSession() {
    if (!miniJeuId) return;
    const durationSeconds = Math.round((Date.now() - startedAt.current) / 1000);
    const summary = await completeSession({
      profil, miniJeuId, currentRung: rung,
      erreursTotal: errorsTotal.current,
      dureeSecondes: durationSeconds,
      totalRounds: targetLength.current,
      startedAt: startedAt.current,
      tempsMoyenParManche: Math.round(durationSeconds / targetLength.current),
    });
    setSessionSummary(summary);
    setSessionDone(true);
  }

  function onTilePress(colorIndex) {
    if (phase !== 'repeating' || jugementEnCoursRef.current) return;
    setActiveIndex(colorIndex);
    setTimeout(() => setActiveIndex(null), 250);

    if (colorIndex === sequence[userIndex]) {
      const nextUserIndex = userIndex + 1;
      if (nextUserIndex === sequence.length) {
        jugementEnCoursRef.current = true;
        maybePlayMemo(memosConfig.current, 'bonne_reponse');
        if (sequence.length >= targetLength.current) {
          if (calibPhase === 'calibrating') {
            const isCorrect = errorsTotal.current === 0;
            speakSmart(isCorrect ? 'Bravo, séquence terminée !' : 'Bien joué, on continue !');
            setTimeout(() => handleCalibrationResult(isCorrect), 500);
          } else {
            setTimeout(finishSession, 500);
          }
        } else {
          retries.current = 0;
          setTimeout(() => startNewSequence(sequence), 700);
        }
      } else {
        setUserIndex(nextUserIndex);
      }
    } else {
      jugementEnCoursRef.current = true;
      errorsTotal.current += 1;
      maybePlayMemo(memosConfig.current, 'mauvaise_reponse');
      retries.current += 1;
      if (retries.current >= 3) {
        if (calibPhase === 'calibrating') {
          setTimeout(() => handleCalibrationResult(false), 500);
        } else {
          setTimeout(finishSession, 500);
        }
      } else {
        setTimeout(() => playSequence(sequence), 700);
      }
    }
  }

  if (sessionDone) {
    return <SessionEndScreen profil={profil} summary={sessionSummary} navigation={navigation} />;
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.mossDeep} />
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={[styles.gameScreenScroll, { backgroundColor: themeBgForGame('coffre_souvenirs') }]}>
      <View style={styles.topBar}>
        <Pressable onPress={() => navigation.goBack()}>
          <Text style={styles.back}>‹</Text>
        </Pressable>
        {calibPhase === 'calibrating' ? <TestNiveauPill /> : (
          <Text style={styles.gameTitle}>🧰 Le Coffre aux Souvenirs</Text>
        )}
        {calibPhase === 'play' && (
          <Pressable
            onPress={() => {
              Alert.alert(
                'Refaire le calibrage ?',
                "On va refaire quelques séquences pour retrouver le bon niveau. C'est rapide !",
                [
                  { text: 'Annuler', style: 'cancel' },
                  {
                    text: 'Oui, on y va !',
                    onPress: () => {
                      const base = Math.min(gameMaxRung, rungFromGradeAndPalier(profil.niveau_defaut, 1));
                      calibCurrentRungRef.current = base;
                      calibStepPhaseRef.current = 'montee';
                      calibRoundsMonteeRef.current = 0;
                      calibRoundsDescenteRef.current = 0;
                      setCalibRoundIndex(0);
                      setCalibPhase('calibrating');
                      targetLength.current = targetLengthForRung(base, gameMaxRung);
                      startNewSequence([]);
                    },
                  },
                ]
              );
            }}
            hitSlop={10}
          >
            <Text style={{ fontSize: 20 }}>🔄</Text>
          </Pressable>
        )}
        <Text style={styles.roundLabel}>
          {calibPhase === 'calibrating' ? `Manche ${calibRoundIndex + 1}` : `${sequence.length}/${targetLength.current}`}
        </Text>
      </View>

      <NiveauBadge rung={rung} />
      {toastNiveau != null && <NiveauSuperieurToast rung={toastNiveau} />}

      <View style={styles.gameCharacter}>
        <BouncingWrap><Noisette size={44} /></BouncingWrap>
      </View>

      <View style={styles.promptZone}>
        <Text style={styles.promptText}>
          {phase === 'watching' ? '👀 Regarde bien la séquence...' : '👆 À toi de la reproduire !'}
        </Text>
        <Pressable
          style={styles.listenButton}
          onPress={() => speakSmart('Regarde bien les couleurs qui s\'allument, puis touche-les dans le même ordre.')}
        >
          <Text style={styles.listenText}>🎤 Écouter</Text>
        </Pressable>
      </View>

      <View style={styles.simonGrid}>
        {SIMON_COLORS.map((c, i) => (
          <Pressable
            key={c.name}
            style={[
              styles.simonTile,
              { backgroundColor: c.color, opacity: activeIndex === i ? 1 : 0.55 },
              activeIndex === i && styles.simonTileActive,
            ]}
            disabled={phase !== 'repeating'}
            onPress={() => onTilePress(i)}
          />
        ))}
      </View>
    </ScrollView>
  );
}

function RecompensesScreen({ route, navigation }) {
  const { profil: profilInitial } = route.params;
  const [profil, setProfil] = useState(profilInitial);
  const [recompenses, setRecompenses] = useState([]);
  const [miniJeux, setMiniJeux] = useState([]);
  const [loading, setLoading] = useState(true);
  const [niveauDeclencheur, setNiveauDeclencheur] = useState('');
  const [description, setDescription] = useState('');
  const [visibleAvant, setVisibleAvant] = useState(true);
  const [porteeJeuId, setPorteeJeuId] = useState(null); // null = tous les jeux
  const [showPorteePicker, setShowPorteePicker] = useState(false);
  const [photoUri, setPhotoUri] = useState(null); // apercu local avant upload
  const [etape1Actif, setEtape1Actif] = useState(true);
  const [etape1Valeur, setEtape1Valeur] = useState('50');
  const [etape2Actif, setEtape2Actif] = useState(true);
  const [etape2Valeur, setEtape2Valeur] = useState('80');
  const [saving, setSaving] = useState(false);
  const [togglingActif, setTogglingActif] = useState(false);
  const [statsGlobal, setStatsGlobal] = useState(null); // { niveau, premierJour }
  const [statsParJeu, setStatsParJeu] = useState({}); // { [mini_jeu_id]: { palier, premiereSession } }

  const load = useCallback(async () => {
    setLoading(true);
    const [{ data }, { data: jeux }, { data: joursActifs }, { data: progressions }, { data: sessions }] = await Promise.all([
      supabase.from('recompenses_parentales').select('*').eq('profil_id', profilInitial.id).order('niveau_declencheur'),
      supabase.from('mini_jeux').select('id, nom').eq('est_bonus', false).order('nom'),
      supabase.from('jours_actifs').select('date').eq('profil_id', profilInitial.id).order('date', { ascending: true }).limit(1),
      supabase.from('progression').select('mini_jeu_id, palier_actuel').eq('profil_id', profilInitial.id),
      supabase.from('sessions_jeu').select('mini_jeu_id, debut').eq('profil_id', profilInitial.id).order('debut', { ascending: true }),
    ]);
    setRecompenses(data ?? []);
    setMiniJeux(jeux ?? []);

    setStatsGlobal({
      niveau: profilInitial.niveau_global ?? 0,
      premierJour: joursActifs?.[0]?.date ?? null,
    });

    const palierParJeu = Object.fromEntries((progressions ?? []).map((p) => [p.mini_jeu_id, p.palier_actuel]));
    const premiereSessionParJeu = {};
    (sessions ?? []).forEach((s) => {
      if (!premiereSessionParJeu[s.mini_jeu_id]) premiereSessionParJeu[s.mini_jeu_id] = s.debut;
    });
    const stats = {};
    Object.keys(palierParJeu).forEach((jeuId) => {
      stats[jeuId] = { palier: palierParJeu[jeuId], premiereSession: premiereSessionParJeu[jeuId] ?? null };
    });
    setStatsParJeu(stats);

    setLoading(false);
  }, [profilInitial.id, profilInitial.niveau_global]);

  useEffect(() => { load(); }, [load]);

  // Accord singulier/pluriel simple pour l'affichage des stats de vitesse
  // (ex. "1 niveau" vs "3 niveaux", "1 semaine" vs "2 semaines").
  function accorder(valeur, singulier, pluriel) {
    return `${valeur} ${Math.abs(valeur) <= 1 ? singulier : pluriel}`;
  }

  // Progression actuelle + vitesse hebdomadaire pour une portee donnee
  // (jeu precis ou global) - reutilisee par le formulaire (avant meme de
  // choisir un niveau declencheur) et par la liste des recompenses.
  function statsPourPortee(miniJeuId) {
    const info = miniJeuId ? statsParJeu[miniJeuId] : null;
    const actuel = miniJeuId ? (info?.palier ?? 0) : (statsGlobal?.niveau ?? 0);
    const premiereDate = miniJeuId ? info?.premiereSession : statsGlobal?.premierJour;
    if (!premiereDate) return { actuel, semaines: null, vitesse: null };

    const joursEcoules = Math.max(1, (Date.now() - new Date(premiereDate).getTime()) / (1000 * 60 * 60 * 24));
    const semaines = Math.max(1, joursEcoules / 7);
    const vitesse = actuel / semaines;
    return { actuel, semaines, vitesse };
  }

  // Calcule progression actuelle / vitesse hebdomadaire / semaines restantes
  // pour une recompense donnee, selon sa portee (un jeu precis ou global).
  // Pas d'historique jour par jour en base : la vitesse est une moyenne
  // depuis le premier jour joue (ou premiere session pour un jeu precis),
  // pas depuis la creation du profil qui peut preceder le premier jeu.
  function statsPourRecompense(item) {
    const { actuel, vitesse } = statsPourPortee(item.mini_jeu_id);
    if (vitesse == null) return { actuel, semaines: null, vitesse: null, semainesRestantes: null };

    const restant = item.niveau_declencheur - actuel;
    const semainesRestantes = vitesse > 0 && restant > 0 ? Math.ceil(restant / vitesse) : (restant <= 0 ? 0 : null);

    return { actuel, vitesse, semainesRestantes };
  }

  async function handleToggleActivees() {
    const nouvelleValeur = !profil.recompenses_activees;
    setTogglingActif(true);
    await supabase.from('profils_enfants').update({ recompenses_activees: nouvelleValeur }).eq('id', profil.id);
    setProfil((p) => ({ ...p, recompenses_activees: nouvelleValeur }));
    setTogglingActif(false);
  }

  async function handleChoisirPhoto(source) {
    const uri = source === 'camera' ? await pickImageFromCamera() : await pickImageFromLibrary();
    if (uri) setPhotoUri(uri);
  }

  async function handleAdd() {
    const niveau = parseInt(niveauDeclencheur, 10);
    if (!niveau || !description.trim()) return;
    setSaving(true);

    let photo_url = null;
    if (photoUri) {
      const { url } = await uploadFileToStorage('recompenses-photos', `${profil.id}-${Date.now()}.jpg`, photoUri, 'image/jpeg');
      photo_url = url;
    }

    const etapes = [];
    if (etape1Actif && parseInt(etape1Valeur, 10) > 0) etapes.push(parseInt(etape1Valeur, 10));
    if (etape2Actif && parseInt(etape2Valeur, 10) > 0) etapes.push(parseInt(etape2Valeur, 10));
    etapes.sort((a, b) => a - b);

    await supabase.from('recompenses_parentales').insert({
      profil_id: profil.id,
      famille_id: profil.famille_id,
      niveau_declencheur: niveau,
      description: description.trim(),
      visible_avant: visibleAvant,
      statut: 'a_faire',
      mini_jeu_id: porteeJeuId,
      photo_url,
      etapes_annonce: etapes,
      derniere_etape_annoncee: 0,
    });
    setNiveauDeclencheur('');
    setDescription('');
    setPorteeJeuId(null);
    setPhotoUri(null);
    setEtape1Actif(true);
    setEtape1Valeur('50');
    setEtape2Actif(true);
    setEtape2Valeur('80');
    setSaving(false);
    load();
  }

  async function handleDelete(id) {
    await supabase.from('recompenses_parentales').delete().eq('id', id);
    load();
  }

  const nomJeuPortee = porteeJeuId ? (miniJeux.find((j) => j.id === porteeJeuId)?.nom ?? '…') : 'Tous les jeux';

  return (
    <>
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.cream }}
      contentContainerStyle={{ padding: 18, paddingTop: 48, paddingBottom: 40 }}
      keyboardShouldPersistTaps="handled"
    >
      <Pressable onPress={() => navigation.goBack()}>
        <Text style={styles.backLabel}>‹ Retour</Text>
      </Pressable>
      <Text style={styles.title}>🎁 Récompenses pour {profil.prenom}</Text>

      <Pressable style={styles.row} onPress={handleToggleActivees} disabled={togglingActif}>
        <View style={[styles.checkbox, profil.recompenses_activees && styles.checkboxChecked]}>
          {profil.recompenses_activees ? <Text style={{ color: '#fff' }}>✓</Text> : null}
        </View>
        <Text style={{ color: colors.ink, fontWeight: '700' }}>
          Activer les récompenses pour {profil.prenom}
        </Text>
      </Pressable>
      {!profil.recompenses_activees && (
        <Text style={[styles.emptyText, { textAlign: 'left', marginBottom: 10 }]}>
          Désactivé : {profil.prenom} ne verra aucune annonce de cadeau, même si des récompenses sont configurées ci-dessous.
        </Text>
      )}

      <View style={styles.rewardForm}>
        <Text style={styles.label}>Ce niveau est compté sur…</Text>
        <Pressable style={styles.input} onPress={() => setShowPorteePicker(true)}>
          <Text style={{ color: colors.ink }}>{nomJeuPortee}</Text>
        </Pressable>

        {(() => {
          const apercu = statsPourPortee(porteeJeuId);
          return (
            <View style={{
              backgroundColor: colors.mossSoft, borderRadius: 10, padding: 10, marginBottom: 12,
            }}>
              <Text style={{ color: colors.ink, fontWeight: '700' }}>
                {profil.prenom} est actuellement au niveau {apercu.actuel}
              </Text>
              <Text style={{ color: colors.ink, marginTop: 2 }}>
                {apercu.vitesse != null
                  ? `Vitesse moyenne : ~${accorder(Math.round(apercu.vitesse * 10) / 10, 'niveau/semaine', 'niveaux/semaine')}`
                  : "Pas encore de session jouée sur cette portée."}
              </Text>
            </View>
          );
        })()}

        <Text style={styles.label}>Niveau qui déclenche la récompense (1 à 1000)</Text>
        <TextInput
          style={styles.input}
          placeholder="ex. 10"
          keyboardType="number-pad"
          value={niveauDeclencheur}
          onChangeText={setNiveauDeclencheur}
        />

        <Text style={styles.label}>Description</Text>
        <TextInput
          style={styles.input}
          placeholder="ex. Sortie au parc, une glace..."
          value={description}
          onChangeText={setDescription}
        />

        <Text style={styles.label}>Photo du cadeau (optionnel)</Text>
        {photoUri ? (
          <Image source={{ uri: photoUri }} style={{ width: 80, height: 80, borderRadius: 12, marginBottom: 8 }} />
        ) : null}
        <View style={{ flexDirection: 'row', gap: 10, marginBottom: 8 }}>
          <Pressable style={[styles.button, { flex: 1, paddingVertical: 8 }]} onPress={() => handleChoisirPhoto('library')}>
            <Text style={styles.buttonText}>🖼️ Galerie</Text>
          </Pressable>
          <Pressable style={[styles.button, { flex: 1, paddingVertical: 8 }]} onPress={() => handleChoisirPhoto('camera')}>
            <Text style={styles.buttonText}>📷 Photo</Text>
          </Pressable>
        </View>

        <Pressable style={styles.row} onPress={() => setVisibleAvant(!visibleAvant)}>
          <View style={[styles.checkbox, visibleAvant && styles.checkboxChecked]}>
            {visibleAvant ? <Text style={{ color: '#fff' }}>✓</Text> : null}
          </View>
          <Text style={{ color: colors.ink }}>Annoncer à l'avance (progression visible pour l'enfant)</Text>
        </Pressable>

        {visibleAvant && (
          <View style={{ marginTop: 6 }}>
            <Text style={styles.label}>Étapes d'annonce avant le déblocage</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 }}>
              <Pressable onPress={() => setEtape1Actif(!etape1Actif)}>
                <View style={[styles.checkbox, etape1Actif && styles.checkboxChecked]}>
                  {etape1Actif ? <Text style={{ color: '#fff' }}>✓</Text> : null}
                </View>
              </Pressable>
              <TextInput
                style={[styles.input, { flex: 1, marginBottom: 0 }]}
                keyboardType="number-pad"
                value={etape1Valeur}
                onChangeText={setEtape1Valeur}
                editable={etape1Actif}
              />
              <Text style={{ color: colors.ink }}>%</Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Pressable onPress={() => setEtape2Actif(!etape2Actif)}>
                <View style={[styles.checkbox, etape2Actif && styles.checkboxChecked]}>
                  {etape2Actif ? <Text style={{ color: '#fff' }}>✓</Text> : null}
                </View>
              </Pressable>
              <TextInput
                style={[styles.input, { flex: 1, marginBottom: 0 }]}
                keyboardType="number-pad"
                value={etape2Valeur}
                onChangeText={setEtape2Valeur}
                editable={etape2Actif}
              />
              <Text style={{ color: colors.ink }}>%</Text>
            </View>
          </View>
        )}

        <Pressable
          style={[styles.button, { opacity: saving ? 0.5 : 1, marginTop: 10 }]}
          onPress={handleAdd}
          disabled={saving}
        >
          <Text style={styles.buttonText}>{saving ? 'Ajout…' : 'Ajouter la récompense'}</Text>
        </Pressable>
      </View>

      {loading ? (
        <ActivityIndicator size="large" color={colors.mossDeep} style={{ marginTop: 20 }} />
      ) : recompenses.length === 0 ? (
        <Text style={styles.emptyText}>Aucune récompense pour l'instant.</Text>
      ) : (
        <View style={{ marginTop: 16 }}>
          {recompenses.map((item) => {
            const stats = statsPourRecompense(item);
            return (
            <View key={item.id} style={styles.rewardRow}>
              {item.photo_url ? (
                <Image source={{ uri: item.photo_url }} style={{ width: 40, height: 40, borderRadius: 8, marginRight: 8 }} />
              ) : null}
              <View style={{ flex: 1 }}>
                <Text style={styles.rewardRowTitle}>
                  Niveau {item.niveau_declencheur} — {item.description}
                </Text>
                <Text style={styles.rewardRowSub}>
                  {item.mini_jeu_id ? (miniJeux.find((j) => j.id === item.mini_jeu_id)?.nom ?? 'Un jeu') : 'Tous les jeux'}
                  {'  ·  '}
                  {item.statut === 'fait' ? '✅ Débloquée' : item.visible_avant ? `🔔 Annoncée (${(item.etapes_annonce ?? []).join('%, ')}%)` : '🎁 Surprise'}
                </Text>
                {item.statut !== 'fait' && (
                  <Text style={[styles.rewardRowSub, { marginTop: 4 }]}>
                    Progression : {stats.actuel} / {item.niveau_declencheur}
                    {stats.vitesse != null && (
                      <>
                        {'  ·  '}~{accorder(Math.round(stats.vitesse * 10) / 10, 'niveau/semaine', 'niveaux/semaine')}
                        {stats.semainesRestantes != null && (
                          <>{'  ·  '}~{accorder(stats.semainesRestantes, 'semaine restante', 'semaines restantes')}</>
                        )}
                      </>
                    )}
                    {stats.vitesse == null && '  ·  pas encore de session jouée'}
                  </Text>
                )}
              </View>
              <Pressable onPress={() => handleDelete(item.id)}>
                <Text style={{ color: colors.error, fontWeight: '700' }}>Suppr.</Text>
              </Pressable>
            </View>
            );
          })}
        </View>
      )}
    </ScrollView>

      <Modal visible={showPorteePicker} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxHeight: '70%' }]}>
            <Text style={styles.modalTitle}>Compter le niveau sur…</Text>
            <ScrollView>
              <Pressable
                style={styles.rewardRow}
                onPress={() => { setPorteeJeuId(null); setShowPorteePicker(false); }}
              >
                <Text style={{ color: colors.ink, fontWeight: porteeJeuId === null ? '800' : '400' }}>
                  Tous les jeux (niveau global)
                </Text>
              </Pressable>
              {miniJeux.map((j) => (
                <Pressable
                  key={j.id}
                  style={styles.rewardRow}
                  onPress={() => { setPorteeJeuId(j.id); setShowPorteePicker(false); }}
                >
                  <Text style={{ color: colors.ink, fontWeight: porteeJeuId === j.id ? '800' : '400' }}>{j.nom}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <Pressable style={styles.button} onPress={() => setShowPorteePicker(false)}>
              <Text style={styles.buttonText}>Fermer</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </>
  );
}

// ============================================================
// Écran parent : ajuster manuellement le niveau (palier) de
// chaque jeu, un par un - utile quand la progression est trop
// inégale d'un jeu à l'autre pour un meme enfant. Reutilise
// l'echelle de rung deja existante partout (1 a MAX_CONTENT_RUNG),
// rien de nouveau a inventer, juste un controle manuel dessus.
// ============================================================
function AjusterNiveauxScreen({ route, navigation }) {
  const { profil } = route.params;
  const [lignes, setLignes] = useState([]); // { mini_jeu_id, nom, competence, niveau, saisie }
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [{ data: jeux }, { data: progressions }] = await Promise.all([
      supabase.from('mini_jeux').select('id, code, nom, competence').eq('est_bonus', false).order('competence').order('nom'),
      supabase.from('progression').select('mini_jeu_id, palier_actuel').eq('profil_id', profil.id),
    ]);
    const palierParJeu = Object.fromEntries((progressions ?? []).map((p) => [p.mini_jeu_id, p.palier_actuel]));
    setLignes((jeux ?? []).map((j) => {
      const niveau = palierParJeu[j.id] ?? 1;
      return { mini_jeu_id: j.id, code: j.code, nom: j.nom, competence: j.competence, niveau, saisie: String(niveau) };
    }));
    setLoading(false);
  }, [profil.id]);

  useEffect(() => { load(); }, [load]);

  function changerSaisie(miniJeuId, texte) {
    setLignes((prev) => prev.map((l) => (l.mini_jeu_id === miniJeuId ? { ...l, saisie: texte } : l)));
  }

  async function valider(ligne) {
    const valeur = Math.max(1, Math.min(MAX_CONTENT_RUNG, parseInt(ligne.saisie, 10) || ligne.niveau));
    setSavingId(ligne.mini_jeu_id);
    await supabase.from('progression').upsert(
      { profil_id: profil.id, mini_jeu_id: ligne.mini_jeu_id, palier_actuel: valeur },
      { onConflict: 'profil_id,mini_jeu_id' }
    );
    setLignes((prev) => prev.map((l) => (l.mini_jeu_id === ligne.mini_jeu_id ? { ...l, niveau: valeur, saisie: String(valeur) } : l)));
    setSavingId(null);
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.cream }}
      contentContainerStyle={{ padding: 18, paddingTop: 48, paddingBottom: 40 }}
      keyboardShouldPersistTaps="handled"
    >
      <Pressable onPress={() => navigation.goBack()}>
        <Text style={styles.backLabel}>‹ Retour</Text>
      </Pressable>
      <Text style={styles.title}>🎚️ Niveaux des jeux de {profil.prenom}</Text>
      <Text style={[styles.emptyText, { textAlign: 'left', marginBottom: 14 }]}>
        Niveau de 1 à {MAX_CONTENT_RUNG}, jeu par jeu. À utiliser si la progression est trop inégale d'un jeu à l'autre.
      </Text>

      {loading ? (
        <ActivityIndicator size="large" color={colors.mossDeep} style={{ marginTop: 20 }} />
      ) : (
        lignes.map((ligne) => (
          <View key={ligne.mini_jeu_id} style={[styles.rewardRow, { alignItems: 'center' }]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rewardRowTitle}>{GAME_ICONS[ligne.code] ?? ''} {ligne.nom}</Text>
              <Text style={styles.rewardRowSub}>Niveau actuel : {ligne.niveau} / {MAX_CONTENT_RUNG}</Text>
            </View>
            <TextInput
              style={[styles.input, { width: 60, marginBottom: 0, textAlign: 'center' }]}
              keyboardType="number-pad"
              value={ligne.saisie}
              onChangeText={(t) => changerSaisie(ligne.mini_jeu_id, t)}
            />
            <Pressable
              style={[styles.button, { paddingVertical: 8, paddingHorizontal: 12, marginLeft: 8, opacity: savingId === ligne.mini_jeu_id ? 0.5 : 1 }]}
              onPress={() => valider(ligne)}
              disabled={savingId === ligne.mini_jeu_id}
            >
              <Text style={styles.buttonText}>OK</Text>
            </Pressable>
          </View>
        ))
      )}
    </ScrollView>
  );
}
const MINUTES_STEP = 5;
const MINUTES_MIN = 5;
const MINUTES_MAX = 120;

const MEMO_CATEGORIES = [
  { key: 'bonne_reponse', label: '✅ Bonne réponse' },
  { key: 'mauvaise_reponse', label: '❌ Mauvaise réponse' },
  { key: 'encouragement_fin', label: '🌟 Encouragement de fin de session réussie' },
];
const FREQUENCE_CHOICES = [
  { value: null, label: 'Désactivé' },
  { value: 5, label: 'Tous les 5' },
  { value: 10, label: 'Tous les 10' },
  { value: 20, label: 'Tous les 20' },
];

function VoixGuideReglages() {
  const [preset, setPreset] = useState(voixReglages.preset);
  const [voiceId, setVoiceId] = useState(voixReglages.voiceId);
  const [voix, setVoix] = useState([]);
  useEffect(() => {
    (async () => {
      try {
        const brut = await AsyncStorage.getItem(CLE_VOIX);
        if (brut) {
          const v = JSON.parse(brut);
          setPreset(v.preset ?? 'standard');
          setVoiceId(v.voiceId ?? null);
        }
      } catch (e) {}
      try {
        const toutes = await Speech.getAvailableVoicesAsync();
        const fr = (toutes || []).filter((v) => String(v.language || '').toLowerCase().startsWith('fr'));
        fr.sort((a, b) => String(b.quality ?? '').localeCompare(String(a.quality ?? '')) || String(a.name).localeCompare(String(b.name)));
        setVoix(fr.slice(0, 12));
      } catch (e) {}
    })();
  }, []);

  async function choisirPreset(key) {
    setPreset(key);
    await sauverVoixReglages({ preset: key });
    speakSmart(PHRASE_ECHANTILLON);
  }
  async function choisirVoix(id) {
    setVoiceId(id);
    await sauverVoixReglages({ voiceId: id });
    speakSmart(PHRASE_ECHANTILLON);
  }

  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={[styles.label, { marginTop: 4 }]}>🗣️ Voix de la guide</Text>
      <Text style={styles.helperText}>Touche une ambiance pour l'écouter. Ce réglage est propre à ce téléphone.</Text>
      <View style={{ gap: 8, marginTop: 6 }}>
        {VOIX_PRESETS.map((v) => {
          const actif = v.key === preset;
          return (
            <Pressable
              key={v.key}
              onPress={() => choisirPreset(v.key)}
              style={{
                flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 14,
                backgroundColor: actif ? colors.mossSoft : '#fff', borderWidth: 2, borderColor: actif ? colors.mossDeep : colors.sand,
              }}
            >
              <Text style={{ fontSize: 26 }}>{v.e}</Text>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '800', color: colors.ink }}>{v.nom}{actif ? '  ✓' : ''}</Text>
                <Text style={{ fontSize: 12, color: colors.ink, opacity: 0.7 }}>{v.desc}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
      {voix.length > 1 && (
        <View style={{ marginTop: 12 }}>
          <Text style={[styles.label, { marginTop: 0 }]}>Timbre de la voix</Text>
          <Text style={styles.helperText}>Les voix françaises installées sur ce téléphone (« Auto » = celle par défaut).</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
            <Pressable
              onPress={() => choisirVoix(null)}
              style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 99, backgroundColor: !voiceId ? colors.mossSoft : '#fff', borderWidth: 2, borderColor: !voiceId ? colors.mossDeep : colors.sand }}
            >
              <Text style={{ fontWeight: '700', color: colors.ink }}>Auto</Text>
            </Pressable>
            {voix.map((v, idx) => {
              const actif = voiceId === v.identifier;
              return (
                <Pressable
                  key={v.identifier}
                  onPress={() => choisirVoix(v.identifier)}
                  style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 99, backgroundColor: actif ? colors.mossSoft : '#fff', borderWidth: 2, borderColor: actif ? colors.mossDeep : colors.sand }}
                >
                  <Text style={{ fontWeight: '700', color: colors.ink }}>Voix {idx + 1}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      )}
    </View>
  );
}

function ReglagesParentauxScreen({ route, navigation }) {
  const { familleId } = route.params;
  const [loading, setLoading] = useState(true);
  const [pin, setPin] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [savingMemos, setSavingMemos] = useState(false);
  const [savedMemos, setSavedMemos] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [showGate, setShowGate] = useState(false);
  const [existingPin, setExistingPin] = useState(null);
  const [frequenceMemos, setFrequenceMemos] = useState(null);
  const [musiqueAmbiance, setMusiqueAmbiance] = useState(DEFAULT_MUSIC_KEY);
  const [savingMusique, setSavingMusique] = useState(false);
  const [savedMusique, setSavedMusique] = useState(false);
  const [memos, setMemos] = useState({ bonne_reponse: [], mauvaise_reponse: [], encouragement_fin: [] });
  const [addingMemo, setAddingMemo] = useState(null);
  const [profils, setProfils] = useState([]);
  const [editingProfilId, setEditingProfilId] = useState(null);
  const [editPrenom, setEditPrenom] = useState('');
  const [editNiveau, setEditNiveau] = useState('gs');
  const [progressionOuverte, setProgressionOuverte] = useState(null);
  const [progressionParProfil, setProgressionParProfil] = useState({});
  const [recompenseStatutParProfil, setRecompenseStatutParProfil] = useState({});
  const [themeOuvertParProfil, setThemeOuvertParProfil] = useState({});
  const [securityEditFor, setSecurityEditFor] = useState(null);
  const [securityChoices, setSecurityChoices] = useState([]);

  function openSecurityAvatarEdit(p) {
    setSecurityEditFor(p.id);
    setSecurityChoices(shuffle(SECURITY_AVATARS).slice(0, 10));
  }

  async function saveSecurityAvatar(emoji) {
    // On leve aussi un eventuel verrouillage en cours : pas de raison de
    // garder l'enfant bloque apres que le parent vient de changer l'avatar.
    await supabase
      .from('profils_enfants')
      .update({ avatar_securite: emoji, verif_locked_until: null })
      .eq('id', securityEditFor);
    setSecurityEditFor(null);
    await loadProfils();
  }

  async function loadMemos() {
    const { data } = await supabase.from('memos_vocaux').select('*').eq('famille_id', familleId);
    const grouped = { bonne_reponse: [], mauvaise_reponse: [], encouragement_fin: [] };
    (data ?? []).forEach((m) => { if (grouped[m.categorie]) grouped[m.categorie].push(m); });
    setMemos(grouped);
  }

  async function loadProfils() {
    const { data } = await supabase
      .from('profils_enfants')
      .select('*')
      .eq('famille_id', familleId)
      .order('prenom');
    setProfils(data ?? []);
  }

  useEffect(() => {
    (async () => {
      const parametres = await getParametresParentaux(familleId);
      setPin(parametres?.code_validation ?? '');
      setExistingPin(parametres?.code_validation ?? null);
      setFrequenceMemos(parametres?.frequence_memos ?? null);
      setMusiqueAmbiance(parametres?.musique_ambiance ?? DEFAULT_MUSIC_KEY);
      await loadMemos();
      await loadProfils();
      setLoading(false);
      // Si un code parent existe deja, on protege l'acces. Sinon (tout premier
      // reglage), on laisse entrer directement pour permettre de le configurer.
      if (parametres?.code_validation) {
        setShowGate(true);
      } else {
        setUnlocked(true);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [familleId]);

  function startEditProfil(p) {
    setEditingProfilId(p.id);
    setEditPrenom(p.prenom);
    setEditNiveau(p.niveau_defaut);
  }

  async function saveEditProfil() {
    if (!editPrenom.trim()) return;
    await supabase
      .from('profils_enfants')
      .update({ prenom: editPrenom.trim(), niveau_defaut: editNiveau })
      .eq('id', editingProfilId);
    setEditingProfilId(null);
    await loadProfils();
  }

  // Laisse choisir de combien avancer (1 a 3 crans), au lieu d'une valeur
  // fixe comme pour reculer.
  function avancerProgression(profilId) {
    Alert.alert(
      'Avancer la progression',
      'De combien de crans veux-tu faire avancer ce profil ?',
      [
        { text: 'Annuler', style: 'cancel' },
        { text: '+1', onPress: () => adjustNiveauGlobal(profilId, 1) },
        { text: '+2', onPress: () => adjustNiveauGlobal(profilId, 2) },
        { text: '+3', onPress: () => adjustNiveauGlobal(profilId, 3) },
      ]
    );
  }

  function adjustNiveauGlobal(profilId, delta) {
    Alert.alert(
      delta > 0 ? 'Avancer la progression' : 'Revenir en arrière',
      delta > 0
        ? `Faire avancer ce profil de ${delta} niveaux ?`
        : `Faire reculer ce profil de ${Math.abs(delta)} niveaux ? Utile si le niveau a monté trop vite.`,
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Confirmer',
          onPress: async () => {
            const profil = profils.find((p) => p.id === profilId);
            const nouveauNiveau = Math.max(0, (profil?.niveau_global ?? 0) + delta);
            await supabase.from('profils_enfants').update({ niveau_global: nouveauNiveau }).eq('id', profilId);
            await loadProfils();
          },
        },
      ]
    );
  }

  function resetProgressionJeux(profilId) {
    Alert.alert(
      'Réinitialiser les jeux',
      "Tous les jeux de ce profil repartiront au niveau de départ (celui de sa classe). Le niveau global (avatar) n'est pas touché. Continuer ?",
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Réinitialiser',
          style: 'destructive',
          onPress: async () => {
            await supabase.from('progression').delete().eq('profil_id', profilId);
            Alert.alert('Fait', 'La progression de tous les jeux a été réinitialisée.');
          },
        },
      ]
    );
  }

  async function toggleProgression(profilId) {
    if (progressionOuverte === profilId) {
      setProgressionOuverte(null);
      return;
    }
    setProgressionOuverte(profilId);
    if (!progressionParProfil[profilId]) {
      const [{ data: progRows }, { data: jeux }] = await Promise.all([
        supabase.from('progression').select('mini_jeu_id, palier_actuel').eq('profil_id', profilId),
        supabase.from('mini_jeux').select('id, code, nom, competence').order('nom'),
      ]);
      const jeuxById = Object.fromEntries((jeux ?? []).map((j) => [j.id, j]));
      const lignes = (progRows ?? [])
        .map((r) => {
          const jeu = jeuxById[r.mini_jeu_id];
          if (!jeu) return null;
          const max = maxRungForGame(jeu.code);
          const note = Math.max(0, Math.min(10, Math.round((r.palier_actuel / max) * 10)));
          return {
            code: jeu.code, nom: jeu.nom, icon: GAME_ICONS[jeu.code] ?? '🎲', note,
            competence: jeu.competence ?? 'autre',
            miniJeuId: r.mini_jeu_id, palier: r.palier_actuel, max,
          };
        })
        .filter(Boolean)
        .sort((a, b) => a.nom.localeCompare(b.nom));
      setProgressionParProfil((prev) => ({ ...prev, [profilId]: lignes }));
    }
    if (!recompenseStatutParProfil[profilId]) {
      const moyenne = await moyenneEtoilesProfil(profilId);
      const seuil = seuilRecompensePersonnalise(profilId);
      setRecompenseStatutParProfil((prev) => ({
        ...prev, [profilId]: { moyenne: Number(moyenne.toFixed(1)), seuil, atteint: moyenne >= seuil },
      }));
    }
  }

  function toggleTheme(profilId, competence) {
    setThemeOuvertParProfil((prev) => {
      const actuel = prev[profilId];
      return { ...prev, [profilId]: actuel === competence ? null : competence };
    });
  }

  async function adjustGamePalier(profilId, ligne, delta) {
    const nouveauPalier = Math.max(1, Math.min(ligne.max, ligne.palier + delta));
    if (nouveauPalier === ligne.palier) return;
    await supabase
      .from('progression')
      .update({ palier_actuel: nouveauPalier })
      .eq('profil_id', profilId)
      .eq('mini_jeu_id', ligne.miniJeuId);
    setProgressionParProfil((prev) => ({
      ...prev,
      [profilId]: prev[profilId].map((l) => (l.code === ligne.code
        ? { ...l, palier: nouveauPalier, note: Math.max(0, Math.min(10, Math.round((nouveauPalier / l.max) * 10))) }
        : l)),
    }));
  }

  function deleteProfil(profilId, prenom) {
    Alert.alert(
      `Supprimer ${prenom} ?`,
      'Toute sa progression, ses sessions et ses récompenses seront définitivement supprimées. Cette action est irréversible.',
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Supprimer',
          style: 'destructive',
          onPress: async () => {
            await supabase.from('progression').delete().eq('profil_id', profilId);
            await supabase.from('sessions_jeu').delete().eq('profil_id', profilId);
            await supabase.from('jours_actifs').delete().eq('profil_id', profilId);
            await supabase.from('recompenses_parentales').delete().eq('profil_id', profilId);
            await supabase.from('profils_enfants').delete().eq('id', profilId);
            await loadProfils();
          },
        },
      ]
    );
  }

  // Sauvegarde du temps de jeu et du code parent : bouton juste en dessous,
  // pour ne jamais avoir a defiler jusqu'en bas de l'ecran pour l'enregistrer.
  async function handleSaveTemps() {
    setSaving(true);
    setSaved(false);
    await supabase
      .from('parametres_parentaux')
      .update({ code_validation: pin.trim() || null })
      .eq('famille_id', familleId);
    setSaving(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  // Change et sauvegarde immediatement le temps de jeu d'UN enfant precis
  // (pas de bouton a chercher : chaque appui sur +/- enregistre tout de suite).
  async function adjustProfilMinutes(profilId, delta) {
    const profil = profils.find((p) => p.id === profilId);
    const actuel = profil?.minutes_max_jour ?? 30;
    const nouveau = Math.max(MINUTES_MIN, Math.min(MINUTES_MAX, actuel + delta));
    setProfils((prev) => prev.map((p) => (p.id === profilId ? { ...p, minutes_max_jour: nouveau } : p)));
    await supabase.from('profils_enfants').update({ minutes_max_jour: nouveau }).eq('id', profilId);
  }

  // Sauvegarde separee pour la frequence des memos vocaux (section eloignee
  // du temps de jeu, autant lui laisser son propre bouton immediat).
  async function handleSaveMemosFrequence() {
    setSavingMemos(true);
    setSavedMemos(false);
    await supabase
      .from('parametres_parentaux')
      .update({ frequence_memos: frequenceMemos })
      .eq('famille_id', familleId);
    setSavingMemos(false);
    setSavedMemos(true);
    setTimeout(() => setSavedMemos(false), 2000);
  }

  // Change la musique tout de suite (pour un aperçu immediat) ET la
  // sauvegarde en base pour qu'elle soit utilisee sur la carte a l'avenir.
  async function handleChooseMusique(key) {
    setMusiqueAmbiance(key);
    setSavingMusique(true);
    setSavedMusique(false);
    await supabase
      .from('parametres_parentaux')
      .update({ musique_ambiance: key })
      .eq('famille_id', familleId);
    startBgMusic(key); // aperçu immediat si une musique est deja en cours
    setSavingMusique(false);
    setSavedMusique(true);
    setTimeout(() => setSavedMusique(false), 2000);
  }

  async function handleAddMemo(categorie) {
    setAddingMemo(categorie);
    await pickAndAddMemo(familleId, categorie);
    await loadMemos();
    setAddingMemo(null);
  }

  async function handleDeleteMemo(id) {
    await supabase.from('memos_vocaux').delete().eq('id', id);
    await loadMemos();
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.mossDeep} />
      </View>
    );
  }

  if (!unlocked) {
    return (
      <View style={styles.center}>
        <Noisette size={64} />
        <Text style={{ marginTop: 12, color: colors.ink, fontWeight: '600' }}>
          Réglages protégés — validation parent requise.
        </Text>
        <ParentGateModal
          visible={showGate}
          expectedPin={existingPin}
          skipTimeStep
          onCancel={() => navigation.goBack()}
          onSuccess={() => {
            setShowGate(false);
            setUnlocked(true);
          }}
        />
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.scrollContainer}>
      <Pressable onPress={() => navigation.goBack()}>
        <Text style={styles.backLabel}>‹ Retour</Text>
      </Pressable>
      <Text style={styles.title}>👪 Réglages parentaux</Text>

      <Text style={[styles.label, { marginTop: 4 }]}>👤 Gérer les profils</Text>
      {profils.map((p) => (
        <View key={p.id} style={styles.profilManageBox}>
          {editingProfilId === p.id ? (
            <>
              <TextInput
                style={styles.input}
                placeholder="Prénom"
                value={editPrenom}
                onChangeText={setEditPrenom}
              />
              <View style={styles.row}>
                {NIVEAU_CHOICES.map((n) => (
                  <Pressable
                    key={n.value}
                    style={[styles.chip, editNiveau === n.value && styles.chipSelected]}
                    onPress={() => setEditNiveau(n.value)}
                  >
                    <Text style={[styles.chipText, editNiveau === n.value && styles.chipTextSelected]}>
                      {n.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Pressable style={[styles.button, { flex: 1 }]} onPress={saveEditProfil}>
                  <Text style={styles.buttonText}>Enregistrer</Text>
                </Pressable>
                <Pressable style={[styles.button, { flex: 1, backgroundColor: colors.sand }]} onPress={() => setEditingProfilId(null)}>
                  <Text style={[styles.buttonText, { color: colors.ink }]}>Annuler</Text>
                </Pressable>
              </View>
            </>
          ) : (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 }}>
                {p.photo_url ? (
                  <Image source={{ uri: p.photo_url }} style={styles.avatarPhoto} />
                ) : (
                  <ProfilAvatarDisplay profil={p} size={32} />
                )}
                <View style={{ flex: 1 }}>
                  <Text style={styles.profilManageName}>{p.prenom}</Text>
                  <Text style={styles.memoEmptyText}>
                    Niveau {p.niveau_global ?? 0} · {NIVEAU_CHOICES.find((n) => n.value === p.niveau_defaut)?.label ?? ''}
                  </Text>
                </View>
              </View>

              <Text style={styles.memoEmptyText}>⏱️ Temps de jeu autorisé par jour</Text>
              <View style={[styles.gaugeRow, { marginBottom: 10 }]}>
                <Pressable
                  style={styles.gaugeButton}
                  onPress={() => adjustProfilMinutes(p.id, -MINUTES_STEP)}
                >
                  <Text style={styles.gaugeButtonText}>−</Text>
                </Pressable>
                <View style={styles.gaugeTrack}>
                  <View
                    style={[
                      styles.gaugeFill,
                      { width: `${Math.min(100, (((p.minutes_max_jour ?? 30) - MINUTES_MIN) / (MINUTES_MAX - MINUTES_MIN)) * 100)}%` },
                    ]}
                  />
                </View>
                <Pressable
                  style={styles.gaugeButton}
                  onPress={() => adjustProfilMinutes(p.id, MINUTES_STEP)}
                >
                  <Text style={styles.gaugeButtonText}>+</Text>
                </Pressable>
              </View>
              <Text style={[styles.gaugeValue, { marginBottom: 10 }]}>
                {p.minutes_max_jour ?? 30} minutes par jour
              </Text>

              <View style={styles.profilManageActions}>
                <Pressable style={styles.profilActionBtn} onPress={() => startEditProfil(p)}>
                  <Text style={styles.profilActionText}>✏️ Modifier</Text>
                </Pressable>
                <Pressable style={styles.profilActionBtn} onPress={() => avancerProgression(p.id)}>
                  <Text style={styles.profilActionText}>▶️ Avancer</Text>
                </Pressable>
                <Pressable style={styles.profilActionBtn} onPress={() => adjustNiveauGlobal(p.id, -5)}>
                  <Text style={styles.profilActionText}>⬅️ Reculer</Text>
                </Pressable>
                <Pressable style={styles.profilActionBtn} onPress={() => resetProgressionJeux(p.id)}>
                  <Text style={styles.profilActionText}>🔄 Réinit. jeux</Text>
                </Pressable>
                <Pressable style={styles.profilActionBtn} onPress={() => toggleProgression(p.id)}>
                  <Text style={styles.profilActionText}>
                    {progressionOuverte === p.id ? '📊 Masquer' : '📊 Progression'}
                  </Text>
                </Pressable>
                <Pressable style={styles.profilActionBtn} onPress={() => deleteProfil(p.id, p.prenom)}>
                  <Text style={[styles.profilActionText, { color: colors.error }]}>🗑️ Suppr.</Text>
                </Pressable>
              </View>

              <Pressable
                style={{
                  flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
                  backgroundColor: colors.mossSoft, borderRadius: 12, paddingVertical: 12, marginTop: 10,
                }}
                onPress={() => openSecurityAvatarEdit(p)}
              >
                <Text style={{ fontSize: 18 }}>🔒</Text>
                <Text style={{ fontWeight: '800', color: colors.mossDeep }}>Changer l'avatar secret de {p.prenom}</Text>
              </Pressable>

              <Pressable
                style={{
                  flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
                  backgroundColor: colors.gold + '33', borderRadius: 12, paddingVertical: 12, marginTop: 10,
                }}
                onPress={() => navigation.navigate('Recompenses', { profil: p })}
              >
                <Text style={{ fontSize: 18 }}>🎀</Text>
                <Text style={{ fontWeight: '800', color: colors.ink }}>Récompenses de {p.prenom}</Text>
              </Pressable>

              <Pressable
                style={{
                  flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
                  backgroundColor: colors.mossSoft, borderRadius: 12, paddingVertical: 12, marginTop: 10,
                }}
                onPress={() => navigation.navigate('AjusterNiveaux', { profil: p })}
              >
                <Text style={{ fontSize: 18 }}>🎚️</Text>
                <Text style={{ fontWeight: '800', color: colors.mossDeep }}>Niveaux des jeux de {p.prenom}</Text>
              </Pressable>

              {securityEditFor === p.id && (
                <View style={[styles.progressionPanel, { alignItems: 'center' }]}>
                  <Text style={[styles.memoEmptyText, { marginBottom: 8 }]}>
                    Avatar secret actuel : {p.avatar_securite ?? '(aucun)'} — choisis-en un nouveau :
                  </Text>
                  <View style={styles.avatarGrid}>
                    {securityChoices.map((a) => (
                      <Pressable key={a} style={styles.avatarTile} onPress={() => saveSecurityAvatar(a)}>
                        <Text style={{ fontSize: 22 }}>{a}</Text>
                      </Pressable>
                    ))}
                  </View>
                  <Pressable style={{ marginTop: 8 }} onPress={() => setSecurityEditFor(null)}>
                    <Text style={{ color: colors.ink, opacity: 0.6 }}>Annuler</Text>
                  </Pressable>
                </View>
              )}

              {progressionOuverte === p.id && (
                <View style={styles.progressionPanel}>
                  {recompenseStatutParProfil[p.id] && (
                    <View style={{
                      flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10,
                      padding: 10, borderRadius: 10,
                      backgroundColor: recompenseStatutParProfil[p.id].atteint ? colors.gold + '44' : 'rgba(0,0,0,0.04)',
                    }}>
                      <Text style={{ fontSize: 18 }}>{recompenseStatutParProfil[p.id].atteint ? '🎁' : '⭐'}</Text>
                      <Text style={{ flex: 1, fontWeight: '700', color: colors.ink, fontSize: 13 }}>
                        {recompenseStatutParProfil[p.id].atteint
                          ? 'Droit à récompense disponible !'
                          : `Moyenne d'étoiles : ${recompenseStatutParProfil[p.id].moyenne}/${recompenseStatutParProfil[p.id].seuil}`}
                      </Text>
                    </View>
                  )}
                  {!progressionParProfil[p.id] ? (
                    <ActivityIndicator color={colors.mossDeep} />
                  ) : progressionParProfil[p.id].length === 0 ? (
                    <Text style={styles.memoEmptyText}>Ce profil n'a encore joué à aucun jeu.</Text>
                  ) : (
                    Object.entries(
                      progressionParProfil[p.id].reduce((groupes, ligne) => {
                        (groupes[ligne.competence] ??= []).push(ligne);
                        return groupes;
                      }, {})
                    )
                      .sort((a, b) => a[0].localeCompare(b[0]))
                      .map(([competence, lignesTheme]) => {
                        const infoTheme = CONTINENTS.find((c) => c.competence === competence);
                        const moyenneTheme = lignesTheme.reduce((s, l) => s + l.note, 0) / lignesTheme.length;
                        const themeEstOuvert = themeOuvertParProfil[p.id] === competence;
                        return (
                          <View key={competence} style={{ marginBottom: 8 }}>
                            <Pressable
                              style={{
                                flexDirection: 'row', alignItems: 'center', gap: 8,
                                paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10,
                                backgroundColor: infoTheme?.bg ?? '#EEE',
                              }}
                              onPress={() => toggleTheme(p.id, competence)}
                            >
                              <Text style={{ fontSize: 18 }}>{infoTheme?.emoji ?? '🎲'}</Text>
                              <Text style={{ flex: 1, fontWeight: '800', color: colors.ink }}>
                                {infoTheme?.nom ?? competence}
                              </Text>
                              <View style={styles.progressionGauge}>
                                {Array.from({ length: 10 }).map((_, i) => (
                                  <View
                                    key={i}
                                    style={[styles.progressionSegment, i < Math.round(moyenneTheme) && styles.progressionSegmentFull]}
                                  />
                                ))}
                              </View>
                              <Text style={styles.progressionNote}>{moyenneTheme.toFixed(1)}/10</Text>
                              <Text style={{ fontSize: 14 }}>{themeEstOuvert ? '▲' : '▼'}</Text>
                            </Pressable>

                            {themeEstOuvert && lignesTheme.map((ligne) => (
                              <View key={ligne.code} style={styles.progressionRow}>
                                <Text style={styles.progressionIcon}>{ligne.icon}</Text>
                                <Text style={styles.progressionNom} numberOfLines={1}>{ligne.nom}</Text>
                                <View style={styles.progressionGauge}>
                                  {Array.from({ length: 10 }).map((_, i) => (
                                    <View
                                      key={i}
                                      style={[
                                        styles.progressionSegment,
                                        i < ligne.note && styles.progressionSegmentFull,
                                      ]}
                                    />
                                  ))}
                                </View>
                                <Text style={styles.progressionNote}>{ligne.note}/10</Text>
                                <Pressable
                                  style={styles.progressionAdjustBtn}
                                  onPress={() => adjustGamePalier(p.id, ligne, -1)}
                                >
                                  <Text style={styles.progressionAdjustText}>−</Text>
                                </Pressable>
                                <Pressable
                                  style={styles.progressionAdjustBtn}
                                  onPress={() => adjustGamePalier(p.id, ligne, 1)}
                                >
                                  <Text style={styles.progressionAdjustText}>+</Text>
                                </Pressable>
                              </View>
                            ))}
                          </View>
                        );
                      })
                  )}
                </View>
              )}
            </>
          )}
        </View>
      ))}

      <View style={styles.rewardForm}>
        <Text style={styles.helperText}>
          Le temps de jeu se règle maintenant individuellement pour chaque enfant, juste au-dessus
          dans "Gérer les profils".
        </Text>

        <Text style={[styles.label, { marginTop: 8 }]}>Code parent (4 chiffres)</Text>
        <Text style={styles.helperText}>
          Sert à valider une session supplémentaire quand le temps est écoulé, si l'empreinte
          digitale n'est pas disponible sur ce téléphone.
        </Text>
        <TextInput
          style={styles.input}
          placeholder="ex. 1234"
          keyboardType="number-pad"
          secureTextEntry
          maxLength={4}
          value={pin}
          onChangeText={setPin}
        />

        <Pressable style={[styles.button, { opacity: saving ? 0.5 : 1, marginTop: 8 }]} onPress={handleSaveTemps} disabled={saving}>
          <Text style={styles.buttonText}>
            {saving ? 'Enregistrement…' : saved ? '✓ Code enregistré' : 'Enregistrer le code'}
          </Text>
        </Pressable>

        <Text style={[styles.label, { marginTop: 24 }]}>🎙️ Mémos vocaux</Text>
        <VoixGuideReglages />
        <Pressable style={[styles.button, { marginBottom: 10 }]} onPress={diagnosticSon}>
          <Text style={styles.buttonText}>🔊 Tester le son</Text>
        </Pressable>
        <Text style={[styles.label, { marginTop: 4 }]}>🎵 Musique d'ambiance</Text>
        <Text style={styles.helperText}>
          Joue doucement sur la carte et dans les sentiers, jamais pendant les jeux
          (pour laisser l'enfant se concentrer).
        </Text>
        <View style={styles.row}>
          {Object.entries(MUSIC_TRACKS).map(([key, track]) => (
            <Pressable
              key={key}
              style={[styles.chip, musiqueAmbiance === key && styles.chipSelected]}
              onPress={() => handleChooseMusique(key)}
            >
              <Text style={[styles.chipText, musiqueAmbiance === key && styles.chipTextSelected]}>
                {track.label}
              </Text>
            </Pressable>
          ))}
        </View>
        {savingMusique && <Text style={styles.helperText}>Enregistrement…</Text>}
        {savedMusique && <Text style={styles.helperText}>✓ Musique enregistrée</Text>}

        <Text style={styles.helperText}>
          Attachez des fichiers audio déjà enregistrés (avec le dictaphone du téléphone,
          par exemple) pour que la voix d'un proche encourage l'enfant pendant les jeux.
          Ils ne remplacent jamais systématiquement les messages habituels.
        </Text>

        <Text style={[styles.label, { marginTop: 12 }]}>Fréquence de déclenchement</Text>
        <View style={styles.row}>
          {FREQUENCE_CHOICES.map((f) => (
            <Pressable
              key={String(f.value)}
              style={[styles.chip, frequenceMemos === f.value && styles.chipSelected]}
              onPress={() => setFrequenceMemos(f.value)}
            >
              <Text style={[styles.chipText, frequenceMemos === f.value && styles.chipTextSelected]}>
                {f.label}
              </Text>
            </Pressable>
          ))}
        </View>
        <Pressable
          style={[styles.button, { opacity: savingMemos ? 0.5 : 1, backgroundColor: colors.sand, marginBottom: 8 }]}
          onPress={handleSaveMemosFrequence}
          disabled={savingMemos}
        >
          <Text style={[styles.buttonText, { color: colors.ink }]}>
            {savingMemos ? 'Enregistrement…' : savedMemos ? '✓ Fréquence enregistrée' : 'Enregistrer la fréquence'}
          </Text>
        </Pressable>

        {MEMO_CATEGORIES.map((cat) => (
          <View key={cat.key} style={styles.memoCategoryBox}>
            <Text style={styles.memoCategoryTitle}>{cat.label}</Text>
            {memos[cat.key].length === 0 ? (
              <Text style={styles.memoEmptyText}>Aucun mémo pour l'instant.</Text>
            ) : (
              memos[cat.key].map((m) => (
                <View key={m.id} style={styles.memoRow}>
                  <Pressable style={styles.memoPlayButton} onPress={() => playPreview(m.audio_url)}>
                    <Text style={{ fontSize: 14 }}>▶️</Text>
                  </Pressable>
                  <Text style={styles.memoRowText} numberOfLines={1}>
                    Mémo du {new Date(m.created_at).toLocaleDateString('fr-FR')}
                  </Text>
                  <Pressable onPress={() => handleDeleteMemo(m.id)}>
                    <Text style={{ color: colors.error, fontWeight: '700' }}>Suppr.</Text>
                  </Pressable>
                </View>
              ))
            )}
            <Pressable
              style={[styles.addMemoButton, { opacity: addingMemo === cat.key ? 0.6 : 1 }]}
              onPress={() => handleAddMemo(cat.key)}
              disabled={addingMemo === cat.key}
            >
              <Text style={styles.addMemoButtonText}>
                {addingMemo === cat.key ? 'Ajout…' : '＋ Ajouter un fichier audio'}
              </Text>
            </Pressable>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

// ============================================================
// PROTOTYPE — La Boule qui Roule
//
// 5e refonte (retour de Thierry apres test) :
//  - Retour au pilotage AU DOIGT (l'inclinaison manquait de reactivite),
//    mais via une barre de controle dediee EN DESSOUS de la zone de jeu
//    (pas directement sur la boule) : suit le doigt au 1 pour 1, sans
//    inertie, pour une reactivite maximale, et rien n'est jamais cache
//    par le doigt puisqu'il reste dans cette bande dediee.
//  - Systeme de vies : toucher un piege fait perdre une vie ; a la 3e,
//    on recommence le trajet depuis le debut (rupture volontaire du
//    principe "jamais puni" par defaut ailleurs dans l'app - decision
//    explicite de Thierry pour ce jeu precis).
//  - Vue paysage + perspective pseudo-3D conservees (non remises en
//    cause cette fois, seule la reactivite du pilotage l'etait).
//  - Architecture prevue pour accueillir plus tard un controle
//    avant/arriere et un tir depuis la boule (vitesseAvance passe par
//    une ref modifiable, pas juste une constante figee par age).
// ============================================================
const BOULE_PISTE_LARGEUR_RATIO = 1;
const BOULE_TAILLE = 39; // -30% par rapport a la version precedente (56)
const BOULE_ITEM_TAILLE_BASE = 51; // -20% par rapport a la version precedente (64)
const BOULE_PIEGE_TAILLE = Math.round(BOULE_ITEM_TAILLE_BASE * 0.8); // -20% supplementaires pour les pieges
const BOULE_DOUBLE_TAP_FENETRE_MS = 380;
const BOULE_TAP_MOUVEMENT_MAX = 26;
const BOULE_TAP_DUREE_MAX_MS = 500;
const BOULE_DISTANCE_VISIBLE = 560;

// Taille de police uniforme des bulles de reponse (geographie) : meme
// taille pour toutes, sauf les reponses longues qui passent sur 2 lignes
// avec une police un peu plus petite (jamais plus de 2 lignes).
function uniformOptionFontSize(option) {
  return String(option).length <= 11 ? 22 : 19;
}
const BOULE_RAYON_COLLISION = 0.075; // taille du CERCLE VISIBLE (rayon) - ne represente plus a lui seul la vraie zone de capture, voir seuilCollision plus bas qui y ajoute le rayon de l'avatar
// Zone de capture verticale, DES DEUX COTES de la ligne du joueur (avant
// ET apres) - retour de Thierry : avant, le contact n'etait verifie qu'a
// l'instant exact ou l'item franchissait UNE LIGNE precise, ce qui
// demandait une precision quasi impossible. Desormais, des que le doigt
// est proche de l'item PENDANT qu'il traverse cette zone (et pas
// seulement pile sur la ligne), ca compte comme touche.
const BOULE_ZONE_CAPTURE_Y = 20; // resserre (etait 95) : une fenetre trop large resolvait (attrape OU rate) l'item bien avant qu'il n'arrive visuellement en bas - retour de Thierry, "les chiffres ne descendent pas jusqu'en bas". Garde juste de quoi compenser la frequence d'images (25/s), pas plus.
const BOULE_VIES_DEPART = 3;
const BOULE_NIVEAUX_PAR_PARTIE = 5; // au-dela, ecran de fin de partie plutot qu'un enchainement infini de niveaux
const BOULE_VARIATION_VITESSE = 0.15; // vitesse tiree aleatoirement entre -15% et +15% de la moyenne, a chaque trajet

// Rampe de vitesse en debut de niveau : chaque niveau correspond a un
// nouveau palier de contenu (nombres ou operation), donc on demarre plus
// doucement (60% de la vitesse cible) puis on remonte progressivement
// vitesse pleine a mesure que l'enfant reussit dans CE niveau - le temps
// de s'habituer aux nouveaux nombres avant que la vitesse ne redevienne
// exigeante. Retour de Thierry : tout augmenter d'un coup a chaque
// palier est trop stressant.
const BOULE_RAMPE_VITESSE_MIN = 0.6;

// Temps de reaction voulu (secondes) avant qu'une lettre/un chiffre a
// collecter n'arrive a hauteur du joueur, une fois le precedent resolu -
// volontairement genereux, surtout pour les CM1-CM2 (mots/phrases plus
// longs a lire que de simples lettres).
//
// distracteurCoutePV : a partir de CE2-CM2 uniquement (retour de Thierry
// apres test - "ca fait partie de l'evolution") - attraper un leurre
// coute une vie, comme un piege. Pour les plus jeunes, se tromper reste
// sans consequence : trouver la bonne reponse suffit.
const BOULE_REGLAGES_AGE = {
  ms_gs: { label: 'MS-GS (3-5 ans)', niveauContenu: 'ms', vitesseAvanceMoyenne: 50, tempsReactionCible: 5.5, intervalleDiversMs: 750, piegeRatio: 0.22, pieceRatio: 0.28, vitesseSupplPiege: [24, 45], pasPossibles: [1], distracteurCoutePV: false, nbLeurresParCible: 2 },
  cp_ce1: { label: 'CP-CE1 (6-7 ans)', niveauContenu: 'cp', vitesseAvanceMoyenne: 78, tempsReactionCible: 6.5, intervalleDiversMs: 600, piegeRatio: 0.28, pieceRatio: 0.3, vitesseSupplPiege: [38, 68], pasPossibles: [1, 2], distracteurCoutePV: false, nbLeurresParCible: 3 },
  ce2_cm2: { label: 'CE2-CM2 (8-11 ans)', niveauContenu: 'ce2', vitesseAvanceMoyenne: 105, tempsReactionCible: 8, intervalleDiversMs: 450, piegeRatio: 0.32, pieceRatio: 0.3, vitesseSupplPiege: [50, 90], pasPossibles: [2, 3, 5], distracteurCoutePV: true, nbLeurresParCible: 4 },
};

// Etapes de CONTENU du mode "chiffres" - alignees directement sur le
// niveau (rung, 1 a MAX_CONTENT_RUNG) : le palier N donne l'etape N.
// Ainsi, augmenter le niveau (a la main dans les reglages, ou en
// jouant) fait evoluer les DEUX a la fois : la vitesse (deja geree par
// calculerDifficulteDepuisRung) ET les nombres/operations demandes -
// plus de niveau qui "n'a l'air de rien changer". Des tranches non
// chevauchantes d'abord (1-10, 11-20, ...), avec des sauts plus grands
// ensuite, puis les 4 operations dans l'ordre, du plus simple au plus
// complexe.
const BOULE_ETAPES_CONTENU = [
  { type: 'nombre', min: 1, max: 10 },
  { type: 'nombre', min: 11, max: 20 },
  { type: 'nombre', min: 21, max: 30 },
  { type: 'nombre', min: 31, max: 40 },
  { type: 'nombre', min: 41, max: 50 },
  { type: 'nombre', min: 50, max: 70 },
  { type: 'nombre', min: 70, max: 100 },
  { type: 'nombre', min: 100, max: 150 },
  { type: 'nombre', min: 150, max: 200 },
  { type: 'nombre', min: 200, max: 300 },
  { type: 'addition', min: 1, max: 5 },
  { type: 'addition', min: 5, max: 15 },
  { type: 'addition', min: 10, max: 30 },
  { type: 'soustraction', min: 1, max: 10 },
  { type: 'soustraction', min: 5, max: 20 },
  { type: 'soustraction', min: 10, max: 50 },
  { type: 'multiplication', min: 2, max: 5, facteurMax: 10 },
  { type: 'multiplication', min: 2, max: 10, facteurMax: 10 },
  { type: 'multiplication', min: 2, max: 12, facteurMax: 12 },
  { type: 'division', min: 2, max: 5, quotientMax: 10 },
  { type: 'division', min: 2, max: 10, quotientMax: 10 },
  { type: 'division', min: 2, max: 12, quotientMax: 12 },
  { type: 'division', min: 2, max: 12, quotientMax: 15 },
  { type: 'division', min: 2, max: 12, quotientMax: 20 },
];

// Le rung (niveau, 1 a MAX_CONTENT_RUNG) donne directement l'etape de
// contenu correspondante - voir BOULE_ETAPES_CONTENU. Augmenter le
// niveau (a la main ou en jouant) fait donc toujours evoluer les
// nombres/operations, jamais juste la vitesse.
function etapeContenuPourRung(rung) {
  const index = Math.max(0, Math.min(BOULE_ETAPES_CONTENU.length - 1, (Number(rung) || 1) - 1));
  return BOULE_ETAPES_CONTENU[index];
}

// Genere la prochaine cible pour l'etape de contenu donnee - soit un
// simple nombre a trouver, soit un petit calcul dont il faut trouver le
// resultat (ex. "4 + 4", cible reelle = 8).
function genererCibleEtapeContenu(etape) {
  const rand = (n) => Math.floor(Math.random() * n);
  const { type, min, max } = etape;
  if (type === 'nombre') {
    const valeur = min + rand(max - min + 1);
    return { valeur, enonce: null };
  }
  if (type === 'addition') {
    const a = min + rand(max - min + 1);
    const b = min + rand(max - min + 1);
    return { valeur: a + b, enonce: `${a} + ${b}` };
  }
  if (type === 'soustraction') {
    const a = min + rand(max - min + 1);
    const b = 1 + rand(a); // toujours <= a, resultat jamais negatif
    return { valeur: a - b, enonce: `${a} - ${b}` };
  }
  if (type === 'multiplication') {
    const table = min + rand(max - min + 1); // la "table" (2 a 5, puis 2 a 10, 2 a 12)
    const facteur = 1 + rand(etape.facteurMax ?? 10);
    return { valeur: table * facteur, enonce: `${table} × ${facteur}` };
  }
  // division : toujours exacte (pas de reste), diviseur dans la plage de l'etape
  const diviseur = min + rand(max - min + 1);
  const quotient = 1 + rand(etape.quotientMax ?? 10);
  return { valeur: quotient, enonce: `${diviseur * quotient} ÷ ${diviseur}` };
}

// Quota de pauses degressif : 50% du nombre d'objets a recolter en tout
// debut d'echelle, jusqu'a 0% des l'entree en CM1 (et au-dela).
function ratioPausesPourRung(rung) {
  const rungCm1 = rungFromGradeAndPalier('cm1', 1);
  const ratio = Math.max(0, Math.min(1, (rung - 1) / Math.max(1, rungCm1 - 1)));
  return 0.5 * (1 - ratio);
}

// Interpolation lineaire simple, utilisee pour toutes les difficultes
// continues ci-dessous.
function interp(rung, maxRung, debut, fin) {
  const t = Math.max(0, Math.min(1, (rung - 1) / Math.max(1, maxRung - 1)));
  return debut + (fin - debut) * t;
}

// Duree (en ms) de la petite pause de lecture juste apres un changement
// de cible : 0,5s pour un simple chiffre en debut de progression, jusqu'a
// 2s pour les operations les plus avancees - retour de Thierry : laisser
// le temps de regarder ce qu'il faut trouver sans risquer de se faire
// toucher par un piege pendant ce court instant.
function dureeLecturePourRung(rung) {
  return interp(rung, MAX_CONTENT_RUNG, 500, 2000);
}

// Difficulte CONTINUE en fonction du rang exact de l'enfant (et non plus
// seulement de 3 paliers figes) - retour de Thierry : avec seulement 3
// paliers, un enfant avance (comme Valerie, dont le rang calibre depasse
// largement son niveau scolaire nominal) ne voyait plus aucune evolution
// une fois dans le palier le plus difficile. Ici, ca evolue en continu
// jusqu'a devenir vraiment difficile au rang maximum.
function calculerDifficulteDepuisRung(rung) {
  const max = MAX_CONTENT_RUNG;
  const rungCe1 = rungFromGradeAndPalier('ce1', 1);
  return {
    vitesseAvanceMoyenne: interp(rung, max, 48, 135),
    tempsReactionCible: interp(rung, max, 7.5, 4.2),
    nbLeurresParCible: Math.round(interp(rung, max, 2, 6)),
    piegeRatio: interp(rung, max, 0.2, 0.42),
    pieceRatio: interp(rung, max, 0.32, 0.22),
    vitesseSupplPiege: [interp(rung, max, 22, 65), interp(rung, max, 42, 115)],
    distracteurCoutePV: rung >= rungCe1,
    // Nombre de reussites D'AFFILEE necessaires pour passer au niveau
    // suivant - plus petit pour les jeunes, plus grand pour les plus
    // grands (retour de Thierry). Progression volontairement rapide vers
    // la vraie difficulte.
    objectifStreak: Math.round(interp(rung, max, 5, 14)),
  };
}

// Rang "represenatif" utilise en mode test manuel (sans profil, donc sans
// calibrage sauvegarde) - sert de point de depart, puis progresse tout
// seul en local (non sauvegarde) a chaque niveau reussi.
function rungRepresentatifPourBucket(cleAge) {
  if (cleAge === 'ms_gs') return rungFromGradeAndPalier('ms', 1);
  if (cleAge === 'cp_ce1') return rungFromGradeAndPalier('cp', 1);
  return rungFromGradeAndPalier('ce2', 1);
}

async function chargerMotPontDesLettres(niveau, palierValue) {
  try {
    const { data: jeu } = await supabase.from('mini_jeux').select('id').eq('code', 'pont_des_lettres').single();
    if (!jeu) return null;
    const { data } = await supabase
      .from('contenu_mini_jeu')
      .select('donnees')
      .eq('mini_jeu_id', jeu.id)
      .eq('niveau', niveau)
      .eq('palier', palierValue)
      .eq('actif', true)
      .limit(30);
    const pool = data ?? [];
    if (pool.length === 0) return null;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    const donnees = pick.donnees;
    const sequence = donnees.options ? donnees.options.slice() : donnees.sequence.slice();
    return { sequence, distracteurs: donnees.distractors ?? [] };
  } catch (e) {
    return null; // non bloquant : le mode chiffres reste disponible
  }
}

function genererLeurre(valeurCible, mode) {
  // En mode mixte, la cible peut etre un nombre OU une lettre au meme
  // niveau de jeu : on decide selon le type reel de la valeur, pas
  // seulement selon le mode general de la partie.
  if (typeof valeurCible === 'number') {
    const delta = 1 + Math.floor(Math.random() * 3);
    const candidat = valeurCible + (Math.random() < 0.5 ? -delta : delta);
    return Math.max(0, candidat === valeurCible ? candidat + 1 : candidat);
  }
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let lettre;
  do {
    lettre = alphabet[Math.floor(Math.random() * alphabet.length)];
  } while (String(lettre).toUpperCase() === String(valeurCible).toUpperCase());
  return lettre;
}

// Un petit calcul adapte a la tranche d'age (mode "calculs") : addition
// simple en MS-GS, addition/soustraction en CP-CE1, addition/soustraction
///multiplication en CE2-CM2.
function genererCalcul(cleAge) {
  const rand = (n) => Math.floor(Math.random() * n);
  if (cleAge === 'ms_gs') {
    const a = 1 + rand(4);
    const b = 1 + rand(4);
    return { enonce: `${a} + ${b}`, resultat: a + b };
  }
  if (cleAge === 'cp_ce1') {
    if (Math.random() < 0.5) {
      const a = 1 + rand(9);
      const b = 1 + rand(9);
      return { enonce: `${a} + ${b}`, resultat: a + b };
    }
    const a = 2 + rand(9);
    const b = 1 + rand(a - 1);
    return { enonce: `${a} - ${b}`, resultat: a - b };
  }
  const roll = Math.random();
  if (roll < 0.4) {
    const a = 5 + rand(20);
    const b = 5 + rand(20);
    return { enonce: `${a} + ${b}`, resultat: a + b };
  }
  if (roll < 0.75) {
    const a = 10 + rand(30);
    const b = 1 + rand(a - 1);
    return { enonce: `${a} - ${b}`, resultat: a - b };
  }
  const a = 2 + rand(9);
  const b = 2 + rand(9);
  return { enonce: `${a} × ${b}`, resultat: a * b };
}

function bucketAgeFromGrade(niveau) {
  if (niveau === 'ms' || niveau === 'gs') return 'ms_gs';
  if (niveau === 'cp' || niveau === 'ce1') return 'cp_ce1';
  return 'ce2_cm2';
}

async function assurerMiniJeuBouleQuiRoule() {
  try {
    const { data: existant } = await supabase.from('mini_jeux').select('id').eq('code', 'boule_qui_roule').maybeSingle();
    if (existant) return existant.id;
    const { data: cree } = await supabase
      .from('mini_jeux')
      .insert({ code: 'boule_qui_roule', nom: 'La Boule qui Roule', competence: 'lecture', est_bonus: false })
      .select('id')
      .maybeSingle();
    return cree?.id ?? null;
  } catch (e) {
    return null; // non bloquant : le jeu reste jouable en mode local si l'enregistrement echoue
  }
}

// Petite animation ephemere a la capture d'un chiffre/lettre (bonne ou
// mauvaise reponse) - se retire elle-meme une fois jouee.
function EffetCapture({ x, y, bon, onDone }) {
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(anim, { toValue: 1, duration: 420, useNativeDriver: true }).start(() => onDone());
  }, []);
  const scale = anim.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0.4, 1.15, 1.4] });
  const opacity = anim.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 0.9, 0] });
  return (
    <Animated.View style={{ position: 'absolute', left: x - 22, top: y - 22, transform: [{ scale }], opacity }}>
      <Text style={{ fontSize: 34 }}>{bon ? '✨' : '💢'}</Text>
    </Animated.View>
  );
}

// ============================================================
// Les Mots Fléchés de la Clairière (jeu bonus, zone "lecture")
// ============================================================
// Nombre de mots par grille et affichage (ou non) de la banque de mots
// selon le niveau - retour de Thierry : mots affiches en MS-GS-CP (4
// mots), plus rien affiche a partir du CE1 (6 mots, juste l'indice).
function motsFlechesReglagePourRung(rung) {
  const estCe1Plus = rung >= rungFromGradeAndPalier('ce1', 1);
  return { nbMots: estCe1Plus ? 6 : 4, banqueVisible: !estCe1Plus };
}

const MOTS_FLECHES_LETTRES_SECOURS = ['A', 'E', 'I', 'L', 'M', 'N', 'O', 'R', 'S', 'T'];

function genererClavierPourMot(mot) {
  const lettresMot = [...new Set(mot.split(''))];
  const dejaPresentes = new Set(lettresMot);
  const secours = shuffle(MOTS_FLECHES_LETTRES_SECOURS.filter((l) => !dejaPresentes.has(l)));
  const nbSecours = Math.min(3, secours.length);
  return shuffle([...lettresMot, ...secours.slice(0, nbSecours)]);
}

function MotsFlechesScreen({ route, navigation }) {
  const memosConfig = useRef(null);
  useEffect(() => { fetchMemosConfig(route.params.profil.famille_id).then((cfg) => { memosConfig.current = cfg; }); }, []);
  useEffect(() => { stopBgMusic(); }, []); // pas de musique pendant les jeux, pour la concentration

  const { profil } = route.params;
  const [loading, setLoading] = useState(true);
  const [miniJeuId, setMiniJeuId] = useState(null);
  const [rung, setRung] = useState(() => rungFromGradeAndPalier(profil.niveau_defaut, 1));
  const toastNiveau = useNiveauSuperieurDetector(rung, miniJeuId, profil.id);
  const [mots, setMots] = useState([]);
  const [motActifIndex, setMotActifIndex] = useState(0);
  const [clavier, setClavier] = useState([]);
  const [lettreErreur, setLettreErreur] = useState(null);
  const [sessionDone, setSessionDone] = useState(false);
  const [sessionSummary, setSessionSummary] = useState(null);
  const errorsTotal = useRef(0);
  const startedAt = useRef(Date.now());

  const [calibPhase, setCalibPhase] = useState('checking');
  const [calibRoundIndex, setCalibRoundIndex] = useState(0);
  const calibCurrentRungRef = useRef(1);
  const calibStepPhaseRef = useRef('montee');
  const calibRoundsMonteeRef = useRef(0);
  const calibRoundsDescenteRef = useRef(0);
  const CALIB_SAUTS_MONTEE = [3, 6, 6];
  const calibMiniJeuIdRef = useRef(null);

  async function chargerGrille(jeuId, currentRung) {
    setLoading(true);
    const { niveau, palier } = gradeAndPalierFromRung(currentRung);
    const { data } = await supabase
      .from('contenu_mini_jeu')
      .select('id, donnees')
      .eq('mini_jeu_id', jeuId)
      .eq('niveau', niveau)
      .eq('palier', palier)
      .eq('actif', true)
      .limit(10);
    const pick = (data ?? [])[Math.floor(Math.random() * (data?.length ?? 1))];
    if (pick) {
      const items = pick.donnees.mots.map((m) => ({
        mot: m.mot.toUpperCase(),
        emoji: m.emoji,
        definition: m.definition,
        rempli: [],
        termine: false,
      }));
      setMots(items);
      setMotActifIndex(0);
      setClavier(genererClavierPourMot(items[0].mot));
      speakSmart('Trouve les mots à partir des indices !');
    }
    errorsTotal.current = 0;
    setLoading(false);
  }

  function terminerCalibrage(finalRung) {
    (async () => {
      try {
        await supabase.from('progression').upsert(
          {
            profil_id: profil.id,
            mini_jeu_id: calibMiniJeuIdRef.current,
            palier_actuel: finalRung,
            details: { streak: 0 },
            temps_reference_secondes: null,
            echecs_consecutifs: 0,
          },
          { onConflict: 'profil_id,mini_jeu_id' }
        );
      } catch (e) {
        // Non bloquant.
      }
    })();
    setRung(finalRung);
    setCalibPhase('play');
    chargerGrille(calibMiniJeuIdRef.current, finalRung);
  }

  function handleCalibrationResult(isCorrect) {
    setCalibRoundIndex((i) => i + 1);
    if (calibStepPhaseRef.current === 'montee') {
      calibRoundsMonteeRef.current += 1;
      if (!isCorrect) {
        calibStepPhaseRef.current = 'descente';
        calibCurrentRungRef.current = Math.max(1, calibCurrentRungRef.current - 3);
        chargerGrille(calibMiniJeuIdRef.current, calibCurrentRungRef.current);
        return;
      }
      if (calibRoundsMonteeRef.current >= 3) {
        terminerCalibrage(Math.min(MAX_CONTENT_RUNG, calibCurrentRungRef.current));
        return;
      }
      const saut = CALIB_SAUTS_MONTEE[calibRoundsMonteeRef.current] ?? 6;
      calibCurrentRungRef.current = Math.min(MAX_CONTENT_RUNG, calibCurrentRungRef.current + saut);
      chargerGrille(calibMiniJeuIdRef.current, calibCurrentRungRef.current);
      return;
    }

    calibRoundsDescenteRef.current += 1;
    if (isCorrect) {
      terminerCalibrage(Math.min(MAX_CONTENT_RUNG, calibCurrentRungRef.current));
      return;
    }
    if (calibRoundsDescenteRef.current >= 2) {
      terminerCalibrage(Math.min(MAX_CONTENT_RUNG, calibCurrentRungRef.current));
      return;
    }
    calibCurrentRungRef.current = Math.max(1, calibCurrentRungRef.current - 3);
    chargerGrille(calibMiniJeuIdRef.current, calibCurrentRungRef.current);
  }

  useEffect(() => {
    (async () => {
      const { data: jeu } = await supabase.from('mini_jeux').select('id').eq('code', 'mots_fleches').single();
      if (!jeu) return;
      setMiniJeuId(jeu.id);
      calibMiniJeuIdRef.current = jeu.id;

      const { data: prog } = await supabase
        .from('progression')
        .select('palier_actuel')
        .eq('profil_id', profil.id)
        .eq('mini_jeu_id', jeu.id)
        .maybeSingle();

      if (!prog) {
        const base = Math.min(MAX_CONTENT_RUNG, rungFromGradeAndPalier(profil.niveau_defaut, 1));
        calibCurrentRungRef.current = base;
        calibStepPhaseRef.current = 'montee';
        calibRoundsMonteeRef.current = 0;
        calibRoundsDescenteRef.current = 0;
        setCalibRoundIndex(0);
        setCalibPhase('calibrating');
        await chargerGrille(jeu.id, base);
        return;
      }

      const startRung = Math.min(prog.palier_actuel, MAX_CONTENT_RUNG);
      setRung(startRung);
      setCalibPhase('play');
      await chargerGrille(jeu.id, startRung);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profil.id]);

  async function finishSession() {
    if (!miniJeuId) return;
    const durationSeconds = Math.round((Date.now() - startedAt.current) / 1000);
    const precomputedRung = await computeStreakRung({
      profil, miniJeuId, currentRung: rung, wasPerfect: errorsTotal.current === 0, maxRung: MAX_CONTENT_RUNG,
    });
    const summary = await completeSession({
      profil, miniJeuId, currentRung: rung,
      erreursTotal: errorsTotal.current,
      dureeSecondes: durationSeconds,
      totalRounds: mots.length,
      startedAt: startedAt.current,
      maxRung: MAX_CONTENT_RUNG,
      precomputedRung,
    });
    setSessionSummary(summary);
    setSessionDone(true);
  }

  // Grille suivante directement, sans repasser par l'ecran de choix du
  // jeu - meme correctif que pour Le Mot Mystere.
  async function proceedToNextGrille() {
    setSessionDone(false);
    setRung(sessionSummary.newRung);
    await chargerGrille(miniJeuId, sessionSummary.newRung);
    startedAt.current = Date.now();
  }

  function activerMot(index) {
    if (mots[index]?.termine) return;
    setMotActifIndex(index);
    setClavier(genererClavierPourMot(mots[index].mot));
  }

  function onLettrePress(lettre) {
    const motActif = mots[motActifIndex];
    if (!motActif || motActif.termine) return;
    const posAttendue = motActif.rempli.length;
    if (lettre !== motActif.mot[posAttendue]) {
      errorsTotal.current += 1;
      maybePlayMemo(memosConfig.current, 'mauvaise_reponse');
      setLettreErreur(lettre);
      setTimeout(() => setLettreErreur(null), 350);
      return;
    }
    const nouveauRempli = [...motActif.rempli, lettre];
    const motTermine = nouveauRempli.length === motActif.mot.length;
    const nouveauxMots = mots.map((m, i) => (i === motActifIndex ? { ...m, rempli: nouveauRempli, termine: motTermine } : m));
    setMots(nouveauxMots);

    if (motTermine) {
      maybePlayMemo(memosConfig.current, 'bonne_reponse');
      speakSmart(`Bravo, ${motActif.mot} !`);
      const tousTermines = nouveauxMots.every((m) => m.termine);
      if (tousTermines) {
        if (calibPhase === 'calibrating') {
          const isCorrect = errorsTotal.current === 0;
          speakSmart(isCorrect ? 'Bravo, grille terminée !' : 'Bien joué, on continue !');
          setTimeout(() => handleCalibrationResult(isCorrect), 600);
        } else {
          setTimeout(finishSession, 600);
        }
        return;
      }
      const prochain = nouveauxMots.findIndex((m) => !m.termine);
      if (prochain !== -1) {
        setMotActifIndex(prochain);
        setClavier(genererClavierPourMot(nouveauxMots[prochain].mot));
      }
    } else {
      setClavier(genererClavierPourMot(motActif.mot));
    }
  }

  if (sessionDone) {
    return (
      <SessionEndScreen
        profil={profil}
        summary={sessionSummary}
        navigation={navigation}
        onContinue={proceedToNextGrille}
      />
    );
  }

  if (loading || mots.length === 0) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.mossDeep} />
      </View>
    );
  }

  const { banqueVisible } = motsFlechesReglagePourRung(rung);
  const motActif = mots[motActifIndex];

  return (
    <ScrollView contentContainerStyle={[styles.gameScreenScroll, { backgroundColor: '#F5EFE0' }]}>
      <View style={styles.topBar}>
        <Pressable onPress={() => navigation.goBack()}>
          <Text style={styles.back}>‹</Text>
        </Pressable>
        {calibPhase === 'calibrating' ? <TestNiveauPill /> : (
          <Text style={styles.gameTitle}>📝 Les Mots Fléchés</Text>
        )}
        <Text style={{ width: 24 }} />
      </View>

      <NiveauBadge rung={rung} />
      {toastNiveau != null && <NiveauSuperieurToast rung={toastNiveau} />}

      {banqueVisible && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginVertical: 10 }}>
          {mots.map((m, i) => (
            <View key={i} style={{
              paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10,
              backgroundColor: m.termine ? colors.success : colors.sand, opacity: m.termine ? 0.6 : 1,
            }}>
              <Text style={{ fontWeight: '700', color: m.termine ? '#fff' : colors.ink, textDecorationLine: m.termine ? 'line-through' : 'none' }}>
                {m.mot}
              </Text>
            </View>
          ))}
        </View>
      )}

      <View style={{ paddingHorizontal: 12 }}>
        {mots.map((m, i) => (
          <Pressable
            key={i}
            onPress={() => activerMot(i)}
            style={{
              flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10,
              backgroundColor: i === motActifIndex ? colors.mossSoft : '#fff',
              borderRadius: 14, padding: 10, borderWidth: 2,
              borderColor: i === motActifIndex ? colors.mossDeep : 'rgba(0,0,0,0.08)',
            }}
          >
            <Text style={{ fontSize: 28 }}>{m.emoji}</Text>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.ink, opacity: 0.75, fontSize: 13, marginBottom: 4 }}>{m.definition}</Text>
              <View style={{ flexDirection: 'row', gap: 4 }}>
                {m.mot.split('').map((lettreCible, li) => (
                  <View key={li} style={{
                    width: 26, height: 30, borderRadius: 6, alignItems: 'center', justifyContent: 'center',
                    backgroundColor: li < m.rempli.length ? colors.mossDeep : 'rgba(0,0,0,0.06)',
                  }}>
                    <Text style={{ fontWeight: '900', color: li < m.rempli.length ? '#fff' : 'transparent' }}>
                      {m.rempli[li] ?? lettreCible}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
            <Pressable onPress={() => speakSmart(m.definition)}>
              <Text style={{ fontSize: 18 }}>🎤</Text>
            </Pressable>
          </Pressable>
        ))}
      </View>

      {motActif && !motActif.termine && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10, marginTop: 14, marginBottom: 20 }}>
          {clavier.map((lettre, i) => (
            <Pressable
              key={i}
              onPress={() => onLettrePress(lettre)}
              style={{
                width: 46, height: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
                backgroundColor: lettreErreur === lettre ? colors.error : colors.gold,
              }}
            >
              <Text style={{ fontSize: 20, fontWeight: '900', color: '#fff' }}>{lettre}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

// ============================================================
// Le Mot Mystère de la Grotte (jeu bonus, zone "logique")
// ============================================================
// Grille de mots meles avec un mot bonus cache dans des cases reservees
// a l'avance (pas "tout ce qui reste") - le contenu (grille, positions
// des mots, cases du mot bonus) est entierement pre-genere et stocke tel
// quel en base, le jeu se contente de l'afficher et de verifier les
// selections de l'enfant.
function MotMystereScreen({ route, navigation }) {
  const memosConfig = useRef(null);
  useEffect(() => { fetchMemosConfig(route.params.profil.famille_id).then((cfg) => { memosConfig.current = cfg; }); }, []);
  useEffect(() => { stopBgMusic(); }, []);

  const { profil } = route.params;
  const { width: screenWidth } = useWindowDimensions();
  const [loading, setLoading] = useState(true);
  const [miniJeuId, setMiniJeuId] = useState(null);
  const [rung, setRung] = useState(() => rungFromGradeAndPalier(profil.niveau_defaut, 1));
  const toastNiveau = useNiveauSuperieurDetector(rung, miniJeuId, profil.id);
  const [grille, setGrille] = useState(null); // { grille: string[], mots: [{mot,positions}], motBonus, cellulesBonus }
  const [motsTrouves, setMotsTrouves] = useState([]);
  const [debutSelection, setDebutSelection] = useState(null); // {r,c}
  const [celluesSurlignees, setCellulesSurlignees] = useState([]); // pendant la selection en cours
  const [erreurFlash, setErreurFlash] = useState(false);
  const [bonusRevele, setBonusRevele] = useState(false);
  const [bonusTrouveEnAvance, setBonusTrouveEnAvance] = useState(false);
  const [sessionDone, setSessionDone] = useState(false);
  const [sessionSummary, setSessionSummary] = useState(null);
  const errorsTotal = useRef(0);
  const startedAt = useRef(Date.now());

  const [calibPhase, setCalibPhase] = useState('checking');
  const [calibRoundIndex, setCalibRoundIndex] = useState(0);
  const calibCurrentRungRef = useRef(1);
  const calibStepPhaseRef = useRef('montee');
  const calibRoundsMonteeRef = useRef(0);
  const calibRoundsDescenteRef = useRef(0);
  const CALIB_SAUTS_MONTEE = [3, 6, 6];
  const calibMiniJeuIdRef = useRef(null);

  async function chargerGrille(jeuId, currentRung) {
    setLoading(true);
    const { niveau, palier } = gradeAndPalierFromRung(currentRung);
    const { data } = await supabase
      .from('contenu_mini_jeu')
      .select('id, donnees')
      .eq('mini_jeu_id', jeuId)
      .eq('niveau', niveau)
      .eq('palier', palier)
      .eq('actif', true)
      .limit(10);
    const pick = (data ?? [])[Math.floor(Math.random() * (data?.length ?? 1))];
    if (pick) {
      setGrille(pick.donnees);
      setMotsTrouves([]);
      setBonusRevele(false);
      setBonusTrouveEnAvance(false);
      setDebutSelection(null);
      setCellulesSurlignees([]);
      speakSmart('Trouve tous les mots cachés dans la grille !');
    }
    errorsTotal.current = 0;
    setLoading(false);
  }

  function terminerCalibrage(finalRung) {
    (async () => {
      try {
        await supabase.from('progression').upsert(
          {
            profil_id: profil.id,
            mini_jeu_id: calibMiniJeuIdRef.current,
            palier_actuel: finalRung,
            details: { streak: 0 },
            temps_reference_secondes: null,
            echecs_consecutifs: 0,
          },
          { onConflict: 'profil_id,mini_jeu_id' }
        );
      } catch (e) {
        // Non bloquant.
      }
    })();
    setRung(finalRung);
    setCalibPhase('play');
    chargerGrille(calibMiniJeuIdRef.current, finalRung);
  }

  function handleCalibrationResult(isCorrect) {
    setCalibRoundIndex((i) => i + 1);
    if (calibStepPhaseRef.current === 'montee') {
      calibRoundsMonteeRef.current += 1;
      if (!isCorrect) {
        calibStepPhaseRef.current = 'descente';
        calibCurrentRungRef.current = Math.max(1, calibCurrentRungRef.current - 3);
        chargerGrille(calibMiniJeuIdRef.current, calibCurrentRungRef.current);
        return;
      }
      if (calibRoundsMonteeRef.current >= 3) {
        terminerCalibrage(Math.min(MAX_CONTENT_RUNG, calibCurrentRungRef.current));
        return;
      }
      const saut = CALIB_SAUTS_MONTEE[calibRoundsMonteeRef.current] ?? 6;
      calibCurrentRungRef.current = Math.min(MAX_CONTENT_RUNG, calibCurrentRungRef.current + saut);
      chargerGrille(calibMiniJeuIdRef.current, calibCurrentRungRef.current);
      return;
    }

    calibRoundsDescenteRef.current += 1;
    if (isCorrect) {
      terminerCalibrage(Math.min(MAX_CONTENT_RUNG, calibCurrentRungRef.current));
      return;
    }
    if (calibRoundsDescenteRef.current >= 2) {
      terminerCalibrage(Math.min(MAX_CONTENT_RUNG, calibCurrentRungRef.current));
      return;
    }
    calibCurrentRungRef.current = Math.max(1, calibCurrentRungRef.current - 3);
    chargerGrille(calibMiniJeuIdRef.current, calibCurrentRungRef.current);
  }

  useEffect(() => {
    (async () => {
      const { data: jeu } = await supabase.from('mini_jeux').select('id').eq('code', 'mot_mystere').single();
      if (!jeu) return;
      setMiniJeuId(jeu.id);
      calibMiniJeuIdRef.current = jeu.id;

      const { data: prog } = await supabase
        .from('progression')
        .select('palier_actuel')
        .eq('profil_id', profil.id)
        .eq('mini_jeu_id', jeu.id)
        .maybeSingle();

      if (!prog) {
        const base = Math.min(MAX_CONTENT_RUNG, rungFromGradeAndPalier(profil.niveau_defaut, 1));
        calibCurrentRungRef.current = base;
        calibStepPhaseRef.current = 'montee';
        calibRoundsMonteeRef.current = 0;
        calibRoundsDescenteRef.current = 0;
        setCalibRoundIndex(0);
        setCalibPhase('calibrating');
        await chargerGrille(jeu.id, base);
        return;
      }

      const startRung = Math.min(prog.palier_actuel, MAX_CONTENT_RUNG);
      setRung(startRung);
      setCalibPhase('play');
      await chargerGrille(jeu.id, startRung);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profil.id]);

  async function finishSession() {
    if (!miniJeuId) return;
    const durationSeconds = Math.round((Date.now() - startedAt.current) / 1000);
    const precomputedRung = await computeStreakRung({
      profil, miniJeuId, currentRung: rung, wasPerfect: errorsTotal.current === 0, maxRung: MAX_CONTENT_RUNG,
    });
    const summary = await completeSession({
      profil, miniJeuId, currentRung: rung,
      erreursTotal: errorsTotal.current,
      dureeSecondes: durationSeconds,
      totalRounds: grille?.mots.length ?? 1,
      startedAt: startedAt.current,
      maxRung: MAX_CONTENT_RUNG,
      precomputedRung,
    });
    setSessionSummary(summary);
    setSessionDone(true);
  }

  // Grille suivante directement (niveau qui vient d'etre calcule dans
  // sessionSummary), sans repasser par l'ecran de choix du jeu - meme
  // logique que les autres jeux (ex. proceedToNextRound du Memory).
  async function proceedToNextGrille() {
    setSessionDone(false);
    setRung(sessionSummary.newRung);
    await chargerGrille(miniJeuId, sessionSummary.newRung);
    startedAt.current = Date.now();
  }

  // Calcule la ligne droite entre deux cases (si elle existe) : meme
  // ligne, meme colonne, ou diagonale exacte. Retourne la liste des
  // cases traversees, dans l'ordre du debut vers la fin.
  function ligneDroiteEntre(r1, c1, r2, c2) {
    const dr = r2 - r1;
    const dc = c2 - c1;
    if (dr !== 0 && dc !== 0 && Math.abs(dr) !== Math.abs(dc)) return null;
    const longueur = Math.max(Math.abs(dr), Math.abs(dc));
    if (longueur === 0) return [[r1, c1]];
    const pasR = dr === 0 ? 0 : dr / Math.abs(dr);
    const pasC = dc === 0 ? 0 : dc / Math.abs(dc);
    const cases = [];
    for (let i = 0; i <= longueur; i++) cases.push([r1 + pasR * i, c1 + pasC * i]);
    return cases;
  }

  function onCasePress(r, c) {
    const niveauTermine = grille && motsTrouves.length === grille.mots.length;
    if (!grille || niveauTermine) return;
    if (!debutSelection) {
      setDebutSelection({ r, c });
      setCellulesSurlignees([[r, c]]);
      return;
    }
    const chemin = ligneDroiteEntre(debutSelection.r, debutSelection.c, r, c);
    if (!chemin) {
      // Pas une ligne droite valide : on recommence la selection ici.
      setDebutSelection({ r, c });
      setCellulesSurlignees([[r, c]]);
      return;
    }
    const lettres = chemin.map(([rr, cc]) => grille.grille[rr][cc]).join('');
    const lettresInverse = lettres.split('').reverse().join('');
    const motTrouve = grille.mots.find(
      (m) => !motsTrouves.includes(m.mot) && (m.mot === lettres || m.mot === lettresInverse)
    );
    const estMotBonus = !bonusTrouveEnAvance && !bonusRevele
      && (lettres === grille.motBonus || lettresInverse === grille.motBonus);

    if (motTrouve) {
      maybePlayMemo(memosConfig.current, 'bonne_reponse');
      speakSmart(`Bravo, ${motTrouve.mot} !`);
      const nouveauxTrouves = [...motsTrouves, motTrouve.mot];
      setMotsTrouves(nouveauxTrouves);
      setDebutSelection(null);
      setCellulesSurlignees([]);
      if (nouveauxTrouves.length === grille.mots.length) {
        if (!bonusRevele) {
          // Pas trouve en avance : revele automatiquement, mais moins
          // recompense que s'il avait ete repere activement.
          setBonusRevele(true);
          if (miniJeuId) attribuerEtoilesNiveau(profil.id, miniJeuId, 1).catch(() => {});
          setTimeout(() => {
            speakSmart(`Le mot mystère était ${grille.motBonus} !`);
          }, 400);
        }
        setTimeout(() => {
          if (calibPhase === 'calibrating') {
            const isCorrect = errorsTotal.current === 0;
            setTimeout(() => handleCalibrationResult(isCorrect), 600);
          } else {
            setTimeout(finishSession, 600);
          }
        }, 2600);
      }
    } else if (estMotBonus) {
      maybePlayMemo(memosConfig.current, 'bonne_reponse');
      speakSmart(`Bravo, tu as trouvé le mot mystère en avance : ${grille.motBonus} ! Deux étoiles bonus !`);
      setBonusTrouveEnAvance(true);
      setBonusRevele(true);
      if (miniJeuId) attribuerEtoilesNiveau(profil.id, miniJeuId, 2).catch(() => {});
      setDebutSelection(null);
      setCellulesSurlignees([]);
    } else {
      errorsTotal.current += 1;
      maybePlayMemo(memosConfig.current, 'mauvaise_reponse');
      setErreurFlash(true);
      setTimeout(() => setErreurFlash(false), 300);
      setDebutSelection(null);
      setCellulesSurlignees([]);
    }
  }

  if (sessionDone) {
    return (
      <SessionEndScreen
        profil={profil}
        summary={sessionSummary}
        navigation={navigation}
        onContinue={proceedToNextGrille}
      />
    );
  }

  if (loading || !grille) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.mossDeep} />
      </View>
    );
  }

  const cols = grille.grille[0].length;
  const rows = grille.grille.length;
  const tailleCase = Math.min(34, Math.floor((screenWidth - 24) / cols));
  const cellulesTrouveesSet = new Set();
  grille.mots.forEach((m) => {
    if (motsTrouves.includes(m.mot)) m.positions.forEach(([r, c]) => cellulesTrouveesSet.add(`${r},${c}`));
  });
  const cellulesBonusSet = new Set(grille.cellulesBonus.map(([r, c]) => `${r},${c}`));
  const cellulesSurlSet = new Set(celluesSurlignees.map(([r, c]) => `${r},${c}`));

  return (
    <ScrollView contentContainerStyle={[styles.gameScreenScroll, { backgroundColor: '#EDE7F6' }]}>
      <View style={styles.topBar}>
        <Pressable onPress={() => navigation.goBack()}>
          <Text style={styles.back}>‹</Text>
        </Pressable>
        {calibPhase === 'calibrating' ? <TestNiveauPill /> : (
          <Text style={styles.gameTitle}>🔎 Le Mot Mystère</Text>
        )}
        <Text style={{ width: 24 }} />
      </View>

      <NiveauBadge rung={rung} />
      {toastNiveau != null && <NiveauSuperieurToast rung={toastNiveau} />}

      <View style={{ alignSelf: 'center', marginVertical: 10 }}>
        {grille.grille.map((rowStr, r) => (
          <View key={r} style={{ flexDirection: 'row' }}>
            {rowStr.split('').map((lettre, c) => {
              const cle = `${r},${c}`;
              const estTrouvee = cellulesTrouveesSet.has(cle);
              const estBonus = bonusRevele && cellulesBonusSet.has(cle);
              const estSurlignee = cellulesSurlSet.has(cle);
              return (
                <Pressable
                  key={c}
                  onPress={() => onCasePress(r, c)}
                  style={{
                    width: tailleCase, height: tailleCase, alignItems: 'center', justifyContent: 'center',
                    backgroundColor: estBonus ? colors.gold : estTrouvee ? colors.success : estSurlignee ? (erreurFlash ? colors.error : colors.mossSoft) : '#fff',
                    borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.08)',
                  }}
                >
                  <Text style={{ fontSize: tailleCase * 0.45, fontWeight: '800', color: (estTrouvee || estBonus) ? '#fff' : colors.ink }}>
                    {lettre}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 8, marginBottom: 12 }}>
        {grille.mots.map((m) => (
          <View key={m.mot} style={{
            paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10,
            backgroundColor: motsTrouves.includes(m.mot) ? colors.success : colors.sand,
            opacity: motsTrouves.includes(m.mot) ? 0.6 : 1,
          }}>
            <Text style={{ fontWeight: '700', color: motsTrouves.includes(m.mot) ? '#fff' : colors.ink, textDecorationLine: motsTrouves.includes(m.mot) ? 'line-through' : 'none' }}>
              {m.mot}
            </Text>
          </View>
        ))}
      </View>

      {bonusRevele && (
        <PopIn style={{ alignItems: 'center', marginBottom: 16 }}>
          <Text style={{ fontSize: 16, fontWeight: '800', color: colors.mossDeep }}>✨ Mot mystère : {grille.motBonus} ✨</Text>
        </PopIn>
      )}
    </ScrollView>
  );
}

function BouleQuiRouleScreen({ route, navigation }) {
  const profil = route?.params?.profil ?? null;
  const memosConfig = useRef(null);
  useEffect(() => { if (profil) fetchMemosConfig(profil.famille_id).then((cfg) => { memosConfig.current = cfg; }); }, [profil]);
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const pisteLargeur = screenWidth * BOULE_PISTE_LARGEUR_RATIO;
  // Hauteur de l'en-tete MESUREE reellement a l'ecran (pas un chiffre fixe
  // devine) - retour de Thierry : un chiffre fixe supposait un en-tete
  // d'une certaine taille, et des qu'on l'a agrandi, la barre de controle
  // s'est retrouvee poussee hors de l'ecran sans qu'on s'en rende compte.
  // Desormais, la piste s'adapte a la vraie taille de l'en-tete, quelle
  // qu'elle soit.
  const [headerHauteur, setHeaderHauteur] = useState(110);
  const BOULE_CONTROLE_HAUTEUR = 86; // zone tactile de deplacement (80) + sa marge (6) - genereuse pour bien poser le doigt
  const pisteHauteur = Math.max(180, screenHeight - headerHauteur - BOULE_CONTROLE_HAUTEUR - 16);
  const horizonY = pisteHauteur * 0.06;
  const joueurY = pisteHauteur - 60;

  // Budget de temps de jeu (meme mecanisme que les autres jeux) : on
  // verifie a chaque fin de niveau, jamais en cours de route, pour ne
  // jamais couper un enfant en pleine action.
  const { extraMinutesGranted } = useContext(ExtraTimeContext);
  const profilPourBudget = profil ?? { id: 'test-local', famille_id: 'test-local', minutes_max_jour: 100000 };
  const { baseRemaining } = useTimeBudget(profilPourBudget);
  const liveRemaining = useLiveCountdown(baseRemaining);
  const effectiveRemaining = profil && baseRemaining != null ? liveRemaining + extraMinutesGranted * 60 : null;
  const limiteAtteinte = effectiveRemaining != null && effectiveRemaining <= 0;

  const [reglage, setReglage] = useState(null);
  const [mode, setMode] = useState(null);
  const [pret, setPret] = useState(false);
  const [chargement, setChargement] = useState(false);
  const [chargementProfil, setChargementProfil] = useState(!!profil);
  const [miniJeuId, setMiniJeuId] = useState(null);

  // Rang unique pilotant toute la difficulte (vitesse, leurres, objectif
  // de serie...). En calibrage automatique, sauvegarde en base a chaque
  // niveau reussi ; en mode test manuel, reste local a la session.
  const [rungJeu, setRungJeu] = useState(null);
  const toastNiveau = useNiveauSuperieurDetector(rungJeu, miniJeuId, profil?.id);

  const [ballXNorm, setBallXNorm] = useState(0.5);
  const [isPaused, setIsPaused] = useState(false);
  const [effets, setEffets] = useState([]); // petites animations a la capture (bonnes/mauvaises)
  const effetIdRef = useRef(1);
  const [distanceParcourue, setDistanceParcourue] = useState(0);
  const [objets, setObjets] = useState([]);
  const [streakActuelle, setStreakActuelle] = useState(0);
  const [niveauxCompletesAffiche, setNiveauxCompletesAffiche] = useState(0);
  const [enonceAffiche, setEnonceAffiche] = useState('');
  const [chiffreAffiche, setChiffreAffiche] = useState(null);
  const [score, setScore] = useState(0);
  const [nbPieces, setNbPieces] = useState(0);
  const [boucliers, setBoucliers] = useState(0);
  const [pausesBonus, setPausesBonus] = useState(0);
  const [vies, setVies] = useState(BOULE_VIES_DEPART);
  const [message, setMessage] = useState(null);
  const [finNiveau, setFinNiveau] = useState(null); // null | 'victoire' | 'echec'
  const [pausesUtilisees, setPausesUtilisees] = useState(0);

  const isPausedRef = useRef(false);
  isPausedRef.current = isPaused;
  const ballXNormRef = useRef(0.5);
  const ballViewRef = useRef(null);
  const objetsRef = useRef([]);
  const objViewRefs = useRef({});
  const positionEcranRef = useRef(null);
  const distanceRef = useRef(0);
  const vitesseAvanceRef = useRef(50); // vitesse "de base" du niveau (fixee au demarrage)
  const facteurVitesseRef = useRef(1); // petite variation aleatoire fixee au demarrage du niveau, reutilisee par la rampe
  const ralentiJusquaRef = useRef(0); // timestamp : effet "ralentissement" (bonus 30 pieces) actif jusqu'a
  const pauseLectureJusquaRef = useRef(0); // timestamp : petite pause (rien ne tombe/n'avance) juste apres un changement de cible, pour laisser le temps de lire
  const blocageJusquaRef = useRef(0); // timestamp : piege "malus" actif jusqu'a (bloque cible/pieces)

  // Generateurs de contenu "sans fin" (remplacent l'ancienne liste figee).
  const cibleEnAttenteRef = useRef(null); // { valeur, enonce? } - item pas encore attrape, redemande tel quel tant qu'il n'est pas reussi
  const lettresQueueRef = useRef([]); // { valeur, estDebutMot, motParle }
  const fetchingLettresRef = useRef(false);
  const palierPrecisRef = useRef(1);
  const tentativesEchoueesRef = useRef(0); // nb de fois ou les vies ont ete epuisees SUR CE NIVEAU
  const niveauxCompletesRef = useRef(0); // nb de niveaux reussis d'affilee DANS CETTE PARTIE

  const nextIdRef = useRef(1);
  const prochainSpawnDiversRef = useRef(0); // timestamp du prochain lacher individuel (aleatoire, jamais fixe)
  const tickRef = useRef(null);
  const touchStartRef = useRef({ x: 0, y: 0, t: 0 });
  const dernierTapRef = useRef(0);
  const dernierToucheXRef = useRef(null); // derniere position X du doigt dans la zone de deplacement (null = pas de contact)
  const dernierRenduBallRef = useRef(0);
  const dernierTickHorlogeRef = useRef(0); // timestamp reel du tick precedent - sert a mesurer le vrai dt ecoule (voir boucle de jeu), au lieu de supposer 40ms a chaque fois

  // IMPORTANT : memoise via useMemo, pas juste recalcule a chaque rendu.
  // Sans ca, conf est un NOUVEL objet a chaque re-rendu (meme quand rien
  // ne change reellement) - et comme la boucle de jeu en depend, glisser
  // le doigt sur la barre de controle (qui redessine l'ecran a chaque
  // mouvement) faisait s'arreter/redemarrer l'intervalle en boucle,
  // donnant l'impression que le jeu ralentit au grand complet.
  const conf = useMemo(
    () => (reglage && rungJeu != null ? { ...BOULE_REGLAGES_AGE[reglage], ...calculerDifficulteDepuisRung(rungJeu) } : null),
    [reglage, rungJeu]
  );
  const pausesAutorisees = conf ? Math.round(conf.objectifStreak * ratioPausesPourRung(rungJeu)) + pausesBonus : 0;

  useEffect(() => {
    if (!profil) { setChargementProfil(false); return; }
    (async () => {
      const jeuId = await assurerMiniJeuBouleQuiRoule();
      setMiniJeuId(jeuId);
      let startRung = rungFromGradeAndPalier(profil.niveau_defaut, 1);
      if (jeuId) {
        try {
          const { data: prog } = await supabase
            .from('progression')
            .select('palier_actuel')
            .eq('profil_id', profil.id)
            .eq('mini_jeu_id', jeuId)
            .maybeSingle();
          if (prog?.palier_actuel) startRung = prog.palier_actuel;
        } catch (e) {
          // Non bloquant : on part du niveau scolaire par defaut.
        }
      }
      setRungJeu(startRung);
      setChargementProfil(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profil?.id]);

  // Calibrage auto : des que le rang est connu, on saute directement a
  // l'ecran de choix du mode avec la tranche d'age deduite du rang.
  useEffect(() => {
    if (profil && !chargementProfil && rungJeu != null && !reglage) {
      const { niveau } = gradeAndPalierFromRung(rungJeu);
      setReglage(bucketAgeFromGrade(niveau));
    }
  }, [profil, chargementProfil, rungJeu, reglage]);

  function basculerPause() {
    if (finNiveau) return;
    if (isPaused) {
      setIsPaused(false);
      return;
    }
    if (pausesUtilisees >= pausesAutorisees) return;
    setPausesUtilisees((p) => p + 1);
    setIsPaused(true);
  }

  // Glissement RELATIF (comme le Labyrinthe de la Grotte) : le doigt peut
  // se poser n'importe ou dans la zone dediee en bas, sans viser une
  // position precise. La vitesse de deplacement de l'avatar suit
  // directement la vitesse du doigt (deplacement = deplacement du doigt),
  // pas un pas fixe - retour de Thierry.
  function onZoneDeplacementDebut(pageX) {
    dernierToucheXRef.current = pageX;
  }
  function onZoneDeplacementMouvement(pageX) {
    if (dernierToucheXRef.current == null) {
      dernierToucheXRef.current = pageX;
      return;
    }
    const dx = pageX - dernierToucheXRef.current;
    dernierToucheXRef.current = pageX;
    const nouveauX = Math.max(0, Math.min(1, ballXNormRef.current + dx / pisteLargeur));
    ballXNormRef.current = nouveauX;
    // Deplacement DIRECT de l'avatar, sans passer par un re-rendu React :
    // l'ecran de jeu est lourd (objets qui tombent, 25 rendus/s) et l'ancien
    // setState throttle faisait attendre l'avatar derriere ces rendus -> retard
    // sur le doigt et pierres prises (retour de Thierry). setNativeProps met a
    // jour la position instantanement ; la collision lit deja la valeur fraiche.
    if (ballViewRef.current) {
      ballViewRef.current.setNativeProps({ style: { left: nouveauX * pisteLargeur - BOULE_TAILLE / 2 } });
    }
  }
  function onZoneDeplacementFin() {
    dernierToucheXRef.current = null;
    dernierRenduBallRef.current = 0;
  }

  function onTouchDebut(e) {
    touchStartRef.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, t: Date.now() };
  }
  function onTouchFin(e) {
    const dx = Math.abs(e.nativeEvent.pageX - touchStartRef.current.x);
    const dy = Math.abs(e.nativeEvent.pageY - touchStartRef.current.y);
    const duree = Date.now() - touchStartRef.current.t;
    if (dx > BOULE_TAP_MOUVEMENT_MAX || dy > BOULE_TAP_MOUVEMENT_MAX || duree > BOULE_TAP_DUREE_MAX_MS) return;

    if (isPausedRef.current) {
      setIsPaused(false);
      return;
    }
    const maintenant = Date.now();
    if (maintenant - dernierTapRef.current < BOULE_DOUBLE_TAP_FENETRE_MS) {
      dernierTapRef.current = 0;
      basculerPause();
    } else {
      dernierTapRef.current = maintenant;
    }
  }

  // Remplit (en tache de fond, sans bloquer) la reserve de lettres a
  // venir - chaque nouveau mot est prononce au moment ou sa premiere
  // lettre apparaitra reellement (pas a l'avance).
  async function assurerQueueLettres(c, rungActuel) {
    if (fetchingLettresRef.current || lettresQueueRef.current.length >= 3) return;
    fetchingLettresRef.current = true;
    try {
      // Le vrai grade scolaire vient du rung (echelle continue, 8 grades),
      // pas de c.niveauContenu qui ne connait que 3 buckets fixes figes
      // au demarrage - meme bug que celui deja corrige pour les nombres :
      // sans ca, les mots ne suivent plus la progression au-dela du
      // bucket de depart.
      const { niveau: gradeActuel } = gradeAndPalierFromRung(rungActuel ?? 1);
      const contenu = await chargerMotPontDesLettres(gradeActuel, palierPrecisRef.current);
      const sequenceMot = contenu?.sequence ?? ['C', 'H', 'A', 'T'];
      const motParle = joinSequenceForSpeech(sequenceMot, gradeActuel);
      lettresQueueRef.current = [
        ...lettresQueueRef.current,
        ...sequenceMot.map((lettre, i) => ({ valeur: lettre, estDebutMot: i === 0, motParle: i === 0 ? motParle : null })),
      ];
    } finally {
      fetchingLettresRef.current = false;
    }
  }

  // Initialise un niveau (nouvelle partie, niveau suivant, ou nouvelle
  // tentative du meme niveau) - point d'entree unique.
  async function initialiserNiveau(cleAge, modeChoisi, rung) {
    setReglage(cleAge);
    setMode(modeChoisi);
    setChargement(true);
    setPret(false);
    setFinNiveau(null);
    const c = { ...BOULE_REGLAGES_AGE[cleAge], ...calculerDifficulteDepuisRung(rung) };
    const facteurVitesse = 1 + (Math.random() * 2 - 1) * BOULE_VARIATION_VITESSE;
    facteurVitesseRef.current = facteurVitesse;
    // Demarre en douceur (rampe) : la vitesse pleine ne sera atteinte
    // qu'apres plusieurs reussites dans ce niveau (voir setStreakActuelle
    // plus bas), pas des le premier objet.
    vitesseAvanceRef.current = c.vitesseAvanceMoyenne * facteurVitesse * BOULE_RAMPE_VITESSE_MIN;
    ralentiJusquaRef.current = 0; // le bonus de ralentissement ne survit pas a un nouveau niveau
    blocageJusquaRef.current = 0;
    cibleEnAttenteRef.current = null;

    const { palier: palierPrecis } = gradeAndPalierFromRung(rung);
    palierPrecisRef.current = palierPrecis;

    if (modeChoisi === 'chiffres') {
      let valeur;
      let enonce;
      try {
        const resultat = genererCibleEtapeContenu(etapeContenuPourRung(rung));
        valeur = resultat.valeur;
        enonce = resultat.enonce;
      } catch (e) {
        // Repli sur un simple nombre si la generation par etape echoue
        // pour une raison quelconque : la partie doit toujours pouvoir demarrer.
        valeur = 1 + Math.floor(Math.random() * 10);
        enonce = null;
      }
      cibleEnAttenteRef.current = { valeur, enonce, annonce: false };
      setChiffreAffiche(valeur); // affiche des le debut, pas seulement au premier passage de la boucle
      setEnonceAffiche(enonce ?? '');
    } else if (modeChoisi === 'lettres') {
      lettresQueueRef.current = [];
      await assurerQueueLettres(c, rung);
      setChiffreAffiche(lettresQueueRef.current[0]?.valeur ?? null); // affiche des le debut, comme pour les chiffres
      setEnonceAffiche('');
    } else if (modeChoisi === 'mixte') {
      lettresQueueRef.current = [];
      if (Math.random() < 0.5) {
        await assurerQueueLettres(c, rung);
        setChiffreAffiche(lettresQueueRef.current[0]?.valeur ?? null);
        setEnonceAffiche('');
      } else {
        let valeur;
        let enonce;
        try {
          const resultat = genererCibleEtapeContenu(etapeContenuPourRung(rung));
          valeur = resultat.valeur;
          enonce = resultat.enonce;
        } catch (e) {
          valeur = 1 + Math.floor(Math.random() * 10);
          enonce = null;
        }
        cibleEnAttenteRef.current = { valeur, enonce, annonce: false };
        setChiffreAffiche(valeur);
        setEnonceAffiche(enonce ?? '');
      }
    } else {
      setChiffreAffiche(null);
      setEnonceAffiche('');
    }
    // Premiere cible du niveau : meme petite pause de lecture que pour
    // les suivantes, avant que quoi que ce soit ne commence a tomber.
    pauseLectureJusquaRef.current = Date.now() + dureeLecturePourRung(rung);

    setStreakActuelle(0);
    setObjets([]);
    objetsRef.current = [];
    distanceRef.current = 0;
    setEffets([]);
    setDistanceParcourue(0);
    ballXNormRef.current = 0.5;
    setBallXNorm(0.5);
    setVies(BOULE_VIES_DEPART);
    setPausesUtilisees(0);
    setMessage(null);
    setIsPaused(false);
    nextIdRef.current = 1000;
    prochainSpawnDiversRef.current = Date.now() + 600;
    setChargement(false);
    setPret(true);
  }

  function demarrerNouvellePartie(cleAge, modeChoisi) {
    tentativesEchoueesRef.current = 0;
    niveauxCompletesRef.current = 0;
    setNiveauxCompletesAffiche(0);
    const rung = profil ? rungJeu : rungRepresentatifPourBucket(cleAge);
    if (!profil) setRungJeu(rung);
    initialiserNiveau(cleAge, modeChoisi, rung);
  }

  function recommencerMemeNiveau() {
    initialiserNiveau(reglage, mode, rungJeu);
  }

  function passerNiveauSuivant() {
    const nouveauRung = Math.min(MAX_CONTENT_RUNG, (rungJeu ?? 1) + 1);
    tentativesEchoueesRef.current = 0;
    setRungJeu(nouveauRung);
    if (profil && miniJeuId) {
      supabase.from('progression').upsert(
        { profil_id: profil.id, mini_jeu_id: miniJeuId, palier_actuel: nouveauRung },
        { onConflict: 'profil_id,mini_jeu_id' }
      ).catch(() => {});
    }
    initialiserNiveau(reglage, mode, nouveauRung);
  }

  function demanderNiveauPlusFacile() {
    const nouveauRung = Math.max(1, (rungJeu ?? 1) - 1);
    tentativesEchoueesRef.current = 0;
    setRungJeu(nouveauRung);
    if (profil && miniJeuId) {
      supabase.from('progression').upsert(
        { profil_id: profil.id, mini_jeu_id: miniJeuId, palier_actuel: nouveauRung },
        { onConflict: 'profil_id,mini_jeu_id' }
      ).catch(() => {});
    }
    initialiserNiveau(reglage, mode, nouveauRung);
  }

  function perdreUneVie() {
    setBoucliers((b) => {
      if (b > 0) {
        setMessage({ texte: 'Protégé par une pièce !', ok: true });
        return b - 1;
      }
      setVies((v) => {
        const restant = v - 1;
        if (restant <= 0) {
          tentativesEchoueesRef.current += 1;
          setFinNiveau('echec');
          return 0;
        }
        setMessage({ texte: `Aïe, un piège ! (${restant} vie${restant > 1 ? 's' : ''} restante${restant > 1 ? 's' : ''})`, ok: false });
        return restant;
      });
      return 0;
    });
  }

  // Piege tres rare : perte immediate et totale, ignore meme les
  // boucliers (c'est voulu - un vrai coup dur, pas juste une vie en moins).
  function perdreToutesLesVies() {
    tentativesEchoueesRef.current += 1;
    setMessage({ texte: 'Piège fatal !', ok: false });
    setVies(0);
    setFinNiveau('echec');
  }

  // Piege "malus" : bloque la prise en compte des bonnes reponses et des
  // pieces pendant 15 secondes (pas de perte de vie directe, mais on est
  // expose aux autres pieges sans pouvoir progresser).
  function activerBlocage() {
    blocageJusquaRef.current = Date.now() + 15000;
    setMessage({ texte: 'Bloqué 15 secondes !', ok: false });
  }

  function ramasserUnePiece() {
    setNbPieces((n) => {
      const suivant = n + 1;
      if (suivant % 30 === 0) {
        ralentiJusquaRef.current = Date.now() + 30000;
        setMessage({ texte: 'Pièce ramassée ! Ralentissement 30s 🐌', ok: true });
      } else if (suivant % 15 === 0) {
        // Bouclier moins frequent qu'avant (etait tous les 5, retour de
        // Thierry : trop present). Verifie avant le %3 pour ne pas etre
        // masque par la pause bonus (15 est aussi multiple de 3).
        setBoucliers((b) => b + 1);
        setMessage({ texte: 'Pièce ramassée ! Bouclier gagné 🛡️', ok: true });
      } else if (suivant % 3 === 0) {
        setPausesBonus((p) => p + 1);
        setMessage({ texte: 'Pièce ramassée ! +1 pause bonus', ok: true });
      } else {
        setMessage({ texte: 'Pièce ramassée !', ok: true });
      }
      return suivant;
    });
  }

  function declencherEffet(xNorm, bon) {
    const id = effetIdRef.current++;
    setEffets((prev) => [...prev, { id, x: xNorm * pisteLargeur, y: joueurY, bon }]);
  }

  // Message de fin de niveau (parle) - victoire ou echec, jamais juste
  // "Bravo" sans explication. Pas d'enchainement automatique : l'enfant
  // relance lui-meme par un tap (voir l'ecran plus bas).
  useEffect(() => {
    if (!finNiveau) return;
    const nom = profil ? speechFriendlyName(profil.prenom) : '';
    if (finNiveau === 'partie_terminee') {
      speakSmart(profil ? `Bravo ${nom} ! Partie terminée, tu as réussi ${BOULE_NIVEAUX_PAR_PARTIE} niveaux !` : `Bravo ! Partie terminée, ${BOULE_NIVEAUX_PAR_PARTIE} niveaux réussis !`);
    } else if (finNiveau === 'victoire') {
      speakSmart(profil ? `Bravo ${nom} ! Niveau supérieur débloqué !` : 'Bravo ! Niveau supérieur débloqué !');
    } else {
      const propose20 = tentativesEchoueesRef.current >= 20;
      const base = profil ? `Pas facile cette fois, ${nom}, mais tu progresses !` : 'Pas facile cette fois, mais tu progresses !';
      speakSmart(propose20 ? `${base} Tu peux essayer un niveau plus facile si tu veux.` : base);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finNiveau]);

  useEffect(() => {
    if (!pret || finNiveau) return;
    dernierTickHorlogeRef.current = Date.now();
    let actif = true;
    let rafId = null;
    const tick = () => {
      if (isPausedRef.current) { dernierTickHorlogeRef.current = Date.now(); return; }
      // dt REEL ecoule depuis le tick precedent, plutot que de supposer que
      // l'intervalle de 40ms s'est ecoule pile - corrige un bug remonte par
      // Thierry (vitesse qui varie de facon incoherente) : sur Android, si
      // le thread JS a un a-coup (rendu, garbage collection...), l'intervalle
      // reel peut etre bien plus long que 40ms, et l'ancien code avancait
      // quand meme le jeu d'un seul cran fixe, faisant paraitre le jeu tantot
      // plus lent, tantot plus rapide selon les a-coups de l'appareil.
      // Plafonne a 150ms : un vrai gros a-coup (retour d'arriere-plan, etc.)
      // ne doit pas faire faire un bond enorme au jeu d'un coup.
      const maintenantHorloge = Date.now();
      const dtReel = (maintenantHorloge - dernierTickHorlogeRef.current) / 1000;
      dernierTickHorlogeRef.current = maintenantHorloge;
      const dt = Math.max(0.001, Math.min(dtReel, 0.15));
      const c = conf;
      // A partir du CM2, une mauvaise reponse (leurre) remet la serie a
      // zero, comme avant - c'est le niveau le plus avance, l'exigence
      // reste elevee. En dessous, se tromper de chiffre/lettre ne penalise
      // plus la serie (retour de Thierry : sinon trop long/dur) - seul le
      // rocher classique 🪨 la remet a zero, pour garder un vrai enjeu.
      const estCM2 = rungJeu != null && rungJeu >= rungFromGradeAndPalier('cm2', 1);

      {
        const prevDist = distanceRef.current;
        const enPauseLecture = Date.now() < pauseLectureJusquaRef.current;
        const vitesseEffective = enPauseLecture ? 0 : vitesseAvanceRef.current * (Date.now() < ralentiJusquaRef.current ? 0.8 : 1);
        const nouvelleDistance = prevDist + vitesseEffective * dt;
        // Vraie zone de capture = rayon du cercle visible autour de l'item
        // + rayon de l'AVATAR lui-meme (pas juste son centre, un point
        // minuscule) - retour de Thierry : l'avatar doit attraper l'item
        // des que leurs deux ronds se touchent, comme a l'oeil, pas
        // seulement quand son centre exact passe pile dans le petit
        // cercle affiche.
        const rayonAvatarNorm = (BOULE_TAILLE / 2) / pisteLargeur;
        const seuilCollision = BOULE_RAYON_COLLISION + rayonAvatarNorm;
        const maintenant = Date.now();

        {
          let liste = objetsRef.current;

          // La cible SEULE doit etre resolue (attrapee ou ratee) avant
          // Plus de "vagues groupees" du tout : chaque chiffre/lettre (bon
          // ou mauvais) tombe indépendamment, a son propre moment
          // aleatoire - exactement comme la pluie, sur le meme principe
          // que les pieges/pieces qui fonctionnaient deja comme ca.
          // On prepare juste la PROCHAINE valeur a chercher (sans la
          // faire tomber tout de suite) des que la precedente a ete
          // resolue (attrapee ou definitivement perdue par manque de
          // vies) - le contenu (mot/calcul/nombre) est genere une fois,
          // puis reste "en reserve" tant qu'il n'est pas attrape.
          if (cibleEnAttenteRef.current == null) {
            if (mode === 'lettres') {
              if (lettresQueueRef.current.length > 0) {
                const item = lettresQueueRef.current.shift();
                cibleEnAttenteRef.current = { valeur: item.valeur, motParle: item.estDebutMot ? item.motParle : null, annonce: false };
                if (lettresQueueRef.current.length < 3) assurerQueueLettres(c, rungJeu);
              }
            } else if (mode === 'calculs') {
              const { enonce, resultat } = genererCalcul(reglage);
              cibleEnAttenteRef.current = { valeur: resultat, enonce, annonce: false };
            } else if (mode === 'mixte') {
              if (lettresQueueRef.current.length > 0) {
                // Termine le mot en cours avant de re-tirer au sort pour le suivant.
                const item = lettresQueueRef.current.shift();
                cibleEnAttenteRef.current = { valeur: item.valeur, motParle: item.estDebutMot ? item.motParle : null, annonce: false };
              } else if (Math.random() < 0.5) {
                // Tire un nouveau mot - peut prendre un instant le temps du
                // chargement, un chiffre pourra etre tire au tick suivant.
                assurerQueueLettres(c, rungJeu);
              } else {
                let valeur;
                let enonce;
                try {
                  const resultat = genererCibleEtapeContenu(etapeContenuPourRung(rungJeu));
                  valeur = resultat.valeur;
                  enonce = resultat.enonce;
                } catch (e) {
                  valeur = 1 + Math.floor(Math.random() * 10);
                  enonce = null;
                }
                cibleEnAttenteRef.current = { valeur, enonce, annonce: false };
              }
            } else {
              let valeur;
              let enonce;
              try {
                const resultat = genererCibleEtapeContenu(etapeContenuPourRung(rungJeu));
                valeur = resultat.valeur;
                enonce = resultat.enonce;
              } catch (e) {
                valeur = 1 + Math.floor(Math.random() * 10);
                enonce = null;
              }
              cibleEnAttenteRef.current = { valeur, enonce, annonce: false };
            }
            if (cibleEnAttenteRef.current) {
              if (mode === 'calculs' || ((mode === 'chiffres' || mode === 'mixte') && cibleEnAttenteRef.current.enonce)) {
                setEnonceAffiche(cibleEnAttenteRef.current.enonce);
              }
              setChiffreAffiche(cibleEnAttenteRef.current.valeur);
              if ((mode === 'chiffres' || mode === 'mixte') && !cibleEnAttenteRef.current.enonce) setEnonceAffiche('');
              // Nouvelle cible : petite pause pour laisser le temps de la
              // lire, rien ne tombe ni n'avance pendant ce court instant.
              pauseLectureJusquaRef.current = maintenant + dureeLecturePourRung(rungJeu);
            }
          }

          // Chaque chiffre/lettre est lache SEUL, jamais en groupe : le
          // prochain instant de lacher est tire aleatoirement a chaque
          // fois (et non a intervalle fixe), pour eviter tout effet de
          // "paquet" - retour de Thierry : c'etait le vrai probleme, pas
          // la position. Position et vitesse totalement libres, sans
          // contrainte de voie/couloir.
          if (!enPauseLecture && maintenant >= prochainSpawnDiversRef.current) {
            prochainSpawnDiversRef.current = maintenant + c.intervalleDiversMs * (0.4 + Math.random() * 1.2);
            const aUneCibleEnVol = liste.some((o) => o.type === 'cible');
            const peutSpawnerCible = !aUneCibleEnVol && cibleEnAttenteRef.current != null;
            const roll = Math.random();
            // Vitesse propre a CHAQUE chiffre/lettre (comme les pieges) :
            // certains tombent plus vite que d'autres, jamais tous a
            // l'identique - donne le vrai effet de pluie demande.
            const vitesseProprePourItem = () => vitesseEffective * (0.15 + Math.random() * 0.45);
            const positionLibre = () => 0.1 + Math.random() * 0.8;

            if (peutSpawnerCible && roll < 0.3) {
              const en = cibleEnAttenteRef.current;
              if (!en.annonce) {
                if (en.motParle) speakSmart(en.motParle);
                // Quand un calcul est ecrit a l'ecran (division, etc.), on ne lit JAMAIS la reponse a voix haute.
                else if ((mode === 'chiffres' || mode === 'mixte') && typeof en.valeur === 'number' && !en.enonce) speakSmart(`Cherche le nombre ${en.valeur}`);
                en.annonce = true;
              }
              liste = [...liste, {
                id: nextIdRef.current++, type: 'cible', x: positionLibre(),
                distance: nouvelleDistance + BOULE_DISTANCE_VISIBLE, valeur: en.valeur,
                vitesseSuppl: vitesseProprePourItem(),
              }];
            } else if (roll < (peutSpawnerCible ? 0.3 : 0) + c.piegeRatio) {
              const [vMin, vMax] = c.vitesseSupplPiege;
              // 3 variantes de piege : le rocher classique (le plus courant),
              // un piege "malus" qui bloque 15s (assez frequent), et un
              // piege "mortel" tres rare qui coute toutes les vies d'un coup.
              const sousRoll = Math.random();
              const typePiege = sousRoll < 0.04 ? 'piege_mortel' : sousRoll < 0.22 ? 'piege_malus' : 'piege';
              liste = [
                ...liste,
                {
                  id: nextIdRef.current++,
                  type: typePiege,
                  x: positionLibre(),
                  distance: nouvelleDistance + BOULE_DISTANCE_VISIBLE + Math.random() * 40,
                  vitesseSuppl: vMin + Math.random() * (vMax - vMin),
                },
              ];
            } else if (roll < (peutSpawnerCible ? 0.3 : 0) + c.piegeRatio + c.pieceRatio) {
              liste = [
                ...liste,
                { id: nextIdRef.current++, type: 'piece', x: positionLibre(), distance: nouvelleDistance + BOULE_DISTANCE_VISIBLE + Math.random() * 40 },
              ];
            } else if (cibleEnAttenteRef.current != null) {
              liste = [...liste, {
                id: nextIdRef.current++, type: 'distracteur', x: positionLibre(),
                distance: nouvelleDistance + BOULE_DISTANCE_VISIBLE, valeur: genererLeurre(cibleEnAttenteRef.current.valeur, mode),
                vitesseSuppl: vitesseProprePourItem(),
              }];
            }
          }

          const suivants = [];
          for (const o of liste) {
            // Pieges ET chiffres/lettres ont chacun leur propre vitesse
            // (vitesseSuppl), en plus de l'avancee de la boule - c'est ce
            // qui donne le vrai effet de pluie a vitesses variees.
            const aVitessePropre = o.vitesseSuppl != null;
            const distanceActuelle = aVitessePropre ? o.distance - o.vitesseSuppl * dt : o.distance;
            const relative = distanceActuelle - nouvelleDistance;
            // Fenetre de capture UNIQUEMENT avant que l'item atteigne la
            // ligne de l'avatar (jamais apres) - retour de Thierry : la
            // version precedente laissait "relative" continuer a baisser
            // sous 0 pendant que l'affichage restait fige pile sur la
            // ligne (impossible d'aller plus bas visuellement), donc
            // l'item semblait geler puis disparaitre d'un coup, decale de
            // ce qui se passait reellement en coulisses. Desormais, on
            // resout TOUJOURS (attrape ou rate) au plus tard au moment ou
            // relative atteint 0 - jamais apres - donc ce qui est affiche
            // correspond exactement a ce qui est detecte.
            const dansLaFenetreDApproche = relative <= BOULE_ZONE_CAPTURE_Y;
            const bienEnFace = dansLaFenetreDApproche && Math.abs(o.x - ballXNormRef.current) < seuilCollision;

            if (bienEnFace || relative <= 0) {
              const atteint = bienEnFace;
              const estBloque = Date.now() < blocageJusquaRef.current;

              if (o.type === 'cible') {
                if (atteint && !estBloque) {
                  maybePlayMemo(memosConfig.current, 'bonne_reponse');
                  setScore((s) => s + 1);
                  const estUneLettre = typeof o.valeur === 'string';
                  setMessage({ texte: estUneLettre ? `Bravo, "${o.valeur}" !` : `Bravo, ${o.valeur} !`, ok: true });
                  if (estUneLettre) speakPhonemeOuTexte(o.valeur);
                  declencherEffet(o.x, true);
                  // Reussi : on avance vers l'item SUIVANT (jamais avant).
                  cibleEnAttenteRef.current = null;
                  setStreakActuelle((prevStreak) => {
                    const nouveau = prevStreak + 1;
                    // Rampe : la vitesse remonte progressivement vers sa
                    // cible a mesure que l'enfant reussit dans CE niveau,
                    // au lieu d'etre a fond des le premier objet.
                    const progressionRampe = Math.min(1, nouveau / Math.max(1, conf.objectifStreak - 1));
                    const facteurRampe = BOULE_RAMPE_VITESSE_MIN + (1 - BOULE_RAMPE_VITESSE_MIN) * progressionRampe;
                    vitesseAvanceRef.current = conf.vitesseAvanceMoyenne * facteurVitesseRef.current * facteurRampe;
                    if (nouveau >= c.objectifStreak) {
                      niveauxCompletesRef.current += 1;
                      setNiveauxCompletesAffiche(niveauxCompletesRef.current);
                      setFinNiveau(niveauxCompletesRef.current >= BOULE_NIVEAUX_PAR_PARTIE ? 'partie_terminee' : 'victoire');
                    }
                    return nouveau;
                  });
                } else {
                  // Loupe (item completement passe sans etre touche, ou
                  // bloque par un piege malus) : avant le CM2, ca ne
                  // remet plus la serie a zero non plus (seul le rocher
                  // le fait desormais) - retour de Thierry, ce cas
                  // precis etait celui qui se declenchait vraiment a
                  // chaque fois qu'un mauvais chiffre etait attrape (la
                  // vraie cible, elle, finissait toujours par etre
                  // loupee de son cote). On redemande exactement le
                  // meme item ensuite (cibleEnAttenteRef pas efface),
                  // aucune vie perdue.
                  setMessage({ texte: estBloque ? 'Bloqué, réessaie dans quelques secondes !' : 'Raté, pas assez précis ! On continue.', ok: false });
                  if (estCM2) setStreakActuelle(0);
                }
              } else if (o.type === 'distracteur') {
                if (atteint) {
                  setMessage({ texte: 'Pas celui-là, continue à chercher !', ok: false });
                  maybePlayMemo(memosConfig.current, 'mauvaise_reponse');
                  if (estCM2) setStreakActuelle(0);
                  declencherEffet(o.x, false);
                  if (c.distracteurCoutePV) perdreUneVie();
                }
              } else if (o.type === 'piege') {
                if (atteint) {
                  perdreUneVie();
                  if (!estCM2) setStreakActuelle(0);
                }
              } else if (o.type === 'piege_mortel') {
                if (atteint) perdreToutesLesVies();
              } else if (o.type === 'piege_malus') {
                if (atteint) activerBlocage();
              } else if (o.type === 'piece') {
                if (atteint && !estBloque) ramasserUnePiece();
              }
              continue;
            }
            suivants.push({ ...o, distance: distanceActuelle });
          }
          const ancienne = objetsRef.current;
          const memeListe = suivants.length === ancienne.length && suivants.every((o, i) => o.id === ancienne[i].id);
          objetsRef.current = suivants;
          distanceRef.current = nouvelleDistance;
          if (!memeListe) {
            // Apparition / disparition d'un objet : seul cas ou React redessine.
            setObjets(suivants);
          } else {
            // Sinon : positions mises a jour directement, sans re-rendu.
            const posFn = positionEcranRef.current;
            for (const o of suivants) {
              const vue = objViewRefs.current[o.id];
              if (!vue || !posFn) continue;
              const ep = o.type === 'piege' || o.type === 'piege_mortel' || o.type === 'piege_malus' ? BOULE_PIEGE_TAILLE : BOULE_ITEM_TAILLE_BASE;
              vue.setNativeProps({ style: { top: posFn(o.distance).y - ep / 2 } });
            }
          }
        }
      }
    };
    // Boucle d'animation calee sur l'ecran (~60 images/s) au lieu d'un
    // setInterval de 40 ms (25/s) : les objets sont deplaces directement
    // (setNativeProps) SANS re-rendu React a chaque image, donc plus aucun
    // a-coup meme sur un telephone modeste.
    const boucle = () => {
      if (!actif) return;
      tick();
      rafId = requestAnimationFrame(boucle);
    };
    rafId = requestAnimationFrame(boucle);
    return () => {
      actif = false;
      if (rafId != null) cancelAnimationFrame(rafId);
    };
  }, [pret, finNiveau, conf, mode, reglage]);

  // --- Ecran 1 : choix de l'age (uniquement en mode test parental) ---
  if (chargementProfil) {
    return (
      <View style={styles.center}>
        <Text style={{ color: colors.ink }}>Chargement du niveau…</Text>
      </View>
    );
  }

  if (!reglage) {
    if (profil) {
      return (
        <View style={styles.center}>
          <Text style={{ color: colors.ink }}>Chargement…</Text>
        </View>
      );
    }
    return (
      <View style={styles.center}>
        <Pressable onPress={() => navigation.goBack()} style={{ position: 'absolute', top: 44, left: 18 }}>
          <Text style={styles.backLabel}>‹ Retour</Text>
        </Pressable>
        <Text style={styles.title}>🔵 Prototype : la Boule qui Roule</Text>
        <Text style={{ textAlign: 'center', color: colors.ink, opacity: 0.7, marginTop: 8, marginBottom: 24, paddingHorizontal: 20 }}>
          Choisis d'abord la tranche d'âge.
        </Text>
        {Object.entries(BOULE_REGLAGES_AGE).map(([cle, r]) => (
          <Pressable key={cle} style={[styles.button, { width: 240, marginTop: 10 }]} onPress={() => setReglage(cle)}>
            <Text style={styles.buttonText}>{r.label}</Text>
          </Pressable>
        ))}
      </View>
    );
  }

  // --- Ecran 2 : choix du mode ---
  if (!pret && !chargement && !finNiveau) {
    return (
      <View style={styles.center}>
        <Pressable onPress={() => (profil ? navigation.goBack() : setReglage(null))} style={{ position: 'absolute', top: 44, left: 18 }}>
          <Text style={styles.backLabel}>‹ Retour</Text>
        </Pressable>
        <Text style={styles.title}>Que veux-tu ramasser ?</Text>
        <Pressable style={[styles.button, { width: 240, marginTop: 16 }]} onPress={() => demarrerNouvellePartie(reglage, 'lettres')}>
          <Text style={styles.buttonText}>🔤 Des lettres (un mot)</Text>
        </Pressable>
        <Pressable style={[styles.button, { width: 240, marginTop: 10 }]} onPress={() => demarrerNouvellePartie(reglage, 'chiffres')}>
          <Text style={styles.buttonText}>🔢 Des chiffres (compter)</Text>
        </Pressable>
        <Pressable style={[styles.button, { width: 240, marginTop: 10 }]} onPress={() => demarrerNouvellePartie(reglage, 'calculs')}>
          <Text style={styles.buttonText}>➕ Un calcul (résultat)</Text>
        </Pressable>
        <Pressable style={[styles.button, { width: 240, marginTop: 10 }]} onPress={() => demarrerNouvellePartie(reglage, 'mixte')}>
          <Text style={styles.buttonText}>🔤🔢 Un mélange des deux</Text>
        </Pressable>
      </View>
    );
  }

  if (chargement) {
    return (
      <View style={styles.center}>
        <Text style={{ color: colors.ink }}>Préparation…</Text>
      </View>
    );
  }

  // --- Ecran de fin de niveau (victoire ou echec) : tap pour relancer ---
  if (finNiveau) {
    if (limiteAtteinte) {
      return (
        <View style={styles.center}>
          <Text style={{ fontSize: 40 }}>⏳</Text>
          <Text style={styles.title}>Temps de jeu terminé</Text>
          <Text style={{ marginTop: 8, color: colors.ink, textAlign: 'center', paddingHorizontal: 24 }}>
            Le temps de jeu du jour est terminé. À demain pour une nouvelle aventure !
          </Text>
          <Pressable style={[styles.button, { marginTop: 20, width: 200 }]} onPress={() => navigation.goBack()}>
            <Text style={styles.buttonText}>Retour à la carte</Text>
          </Pressable>
        </View>
      );
    }
    if (finNiveau === 'partie_terminee') {
      return (
        <View style={styles.center}>
          <Text style={{ fontSize: 52 }}>🏆</Text>
          <Text style={styles.title}>Partie terminée !</Text>
          <Text style={{ marginTop: 8, color: colors.ink, textAlign: 'center' }}>
            {BOULE_NIVEAUX_PAR_PARTIE} niveaux réussis · ★ {score} · 🪙 {nbPieces}
          </Text>
          <Pressable style={[styles.button, { marginTop: 22, width: 220 }]} onPress={() => demarrerNouvellePartie(reglage, mode)}>
            <Text style={styles.buttonText}>Nouvelle partie</Text>
          </Pressable>
          <Pressable style={{ marginTop: 14, padding: 8 }} onPress={() => { setReglage(null); setPret(false); setFinNiveau(null); }}>
            <Text style={styles.backLabel}>‹ Retour à la carte</Text>
          </Pressable>
        </View>
      );
    }
    const propose20 = finNiveau === 'echec' && tentativesEchoueesRef.current >= 20;
    return (
      <Pressable style={styles.center} onPress={finNiveau === 'victoire' ? passerNiveauSuivant : recommencerMemeNiveau}>
        <Text style={{ fontSize: 48 }}>{finNiveau === 'victoire' ? '🎉' : '💪'}</Text>
        <Text style={styles.title}>{finNiveau === 'victoire' ? 'Niveau supérieur !' : 'On recommence !'}</Text>
        <Text style={{ marginTop: 8, color: colors.ink }}>
          Pièces : {nbPieces} {boucliers > 0 ? `· Boucliers : ${boucliers}` : ''}
        </Text>
        {propose20 && (
          <View style={{ marginTop: 16, backgroundColor: '#FFF3D6', borderRadius: 12, padding: 12, marginHorizontal: 24 }}>
            <Text style={{ textAlign: 'center', color: colors.ink }}>
              Ce niveau est difficile. Tu peux essayer un niveau plus facile si tu veux !
            </Text>
          </View>
        )}
        <Text style={{ marginTop: 18, color: colors.ink, opacity: 0.5, fontSize: 12 }}>touche l'écran pour continuer</Text>
        <Pressable
          style={{ marginTop: 14, padding: 8 }}
          onPress={(e) => { e.stopPropagation?.(); demanderNiveauPlusFacile(); }}
        >
          <Text style={styles.backLabel}>⬇️ Niveau plus facile</Text>
        </Pressable>
      </Pressable>
    );
  }

  function positionEcran(distanceObjet) {
    const relative = distanceObjet - distanceRef.current;
    const p = Math.max(0, Math.min(1, 1 - relative / BOULE_DISTANCE_VISIBLE));
    // Effet de perspective adouci (1.5 au lieu de 2) - bug remonte par
    // Thierry (contact incoherent avec les lettres/chiffres) : avec un
    // exposant de 2, la position AFFICHEE accelere jusqu'a 2x plus vite que
    // le calcul de contact juste avant la ligne d'attrapage (qui, lui, reste
    // parfaitement lineaire - voir seuilCollision plus haut) : l'objet
    // semblait "bondir" pile pres de la boule, decale de l'instant reel ou
    // le contact se resout. Un exposant plus doux garde l'effet de
    // perspective (lent au loin, plus rapide pres de la boule) tout en
    // reduisant cet ecart pres de la ligne de contact.
    const easedP = Math.pow(p, 1.5);
    const y = horizonY + (joueurY - horizonY) * easedP;
    return { relative, p, y };
  }

  positionEcranRef.current = positionEcran;

  const affichageCible = (mode === 'calculs' || ((mode === 'chiffres' || mode === 'mixte') && enonceAffiche))
    ? `${enonceAffiche} = ?`
    : `Cherche : ${chiffreAffiche ?? ''}`;

  const objetsVisibles = objetsRef.current
    .map((o) => ({ ...o, pos: positionEcran(o.distance) }))
    .filter((o) => o.pos.relative > -20 && o.pos.relative <= BOULE_DISTANCE_VISIBLE)
    .sort((a, b) => b.pos.relative - a.pos.relative);

  const ballScreenX = ballXNormRef.current * pisteLargeur;

  return (
    <View style={{ flex: 1, backgroundColor: colors.cream, paddingTop: 6 }}>
      <View onLayout={(e) => setHeaderHauteur(e.nativeEvent.layout.height)}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, minHeight: 32 }}>
          <Pressable onPress={() => { setReglage(null); setPret(false); setFinNiveau(null); }}>
            <Text style={[styles.backLabel, { fontSize: 13 }]}>‹ Retour</Text>
          </Pressable>
          <Text style={{ fontWeight: '800', fontSize: 18 }}>
            <Text style={{ color: colors.gold }}>★ {score} 🪙{nbPieces}{boucliers > 0 ? ` 🛡️${boucliers}` : ''}</Text>
            <Text style={{ color: colors.error }}>  {'❤️'.repeat(vies)}</Text>
          </Text>
        </View>
        <View style={{
          alignSelf: 'center', backgroundColor: colors.mossDeep, borderRadius: 16,
          paddingHorizontal: 22, paddingVertical: 6, marginTop: 4, marginBottom: 2,
        }}>
          <Text style={{ fontWeight: '900', color: '#fff', fontSize: 32, textAlign: 'center' }} numberOfLines={1} adjustsFontSizeToFit>
            {affichageCible ?? ' '}
          </Text>
        </View>
        <Text style={{ textAlign: 'center', fontSize: 16, fontWeight: '700', color: colors.ink, opacity: 0.75, marginTop: 3 }}>
          Série : {streakActuelle}/{conf.objectifStreak} · Partie : {niveauxCompletesAffiche}/{BOULE_NIVEAUX_PAR_PARTIE}
        </Text>
        <NiveauBadge rung={rungJeu} />
        {toastNiveau != null && <NiveauSuperieurToast rung={toastNiveau} />}

        {/* Hauteur fixe reservee (le message apparait/disparait sans arret
            pendant la partie - s'il changeait la hauteur mesuree a chaque
            fois, la piste de jeu bougerait en permanence). */}
        <View style={{ height: 16, justifyContent: 'center' }}>
          {message && (
            <Text style={{ textAlign: 'center', fontSize: 12, fontWeight: '700', color: message.ok ? colors.success : colors.error }}>
              {message.texte}
            </Text>
          )}
        </View>
      </View>

      <View
        collapsable={false}
        onStartShouldSetResponder={() => true}
        onResponderGrant={onTouchDebut}
        onResponderRelease={onTouchFin}
        style={{
          width: pisteLargeur, height: pisteHauteur, alignSelf: 'center', marginTop: 4,
          borderRadius: 16, overflow: 'hidden', borderWidth: 2, borderColor: colors.mossSoft,
        }}
      >
        <View style={{ position: 'absolute', left: 0, right: 0, top: 0, height: horizonY + 16, backgroundColor: '#CFEFEA' }} />
        <View style={{ position: 'absolute', left: 0, right: 0, top: horizonY + 16, bottom: 0, backgroundColor: '#EAF6E4' }} />

        {objetsVisibles.map((o) => {
          const x = o.x * pisteLargeur;
          const estPiegeQuelconque = o.type === 'piege' || o.type === 'piege_mortel' || o.type === 'piege_malus';
          const taille = estPiegeQuelconque ? BOULE_PIEGE_TAILLE : BOULE_ITEM_TAILLE_BASE;
          const estLettreOuChiffre = o.type === 'cible' || o.type === 'distracteur';
          if (estLettreOuChiffre || estPiegeQuelconque) {
            // Le cercle correspond a la vraie zone de contact (pas juste
            // decoratif) : aide l'enfant a voir precisement ou viser -
            // et sa couleur dit d'un coup d'oeil s'il faut foncer dessus
            // ou l'eviter (retour de Thierry : difficile de juger la
            // zone de contact, notamment pour les rochers).
            const diametreZone = BOULE_RAYON_COLLISION * 2 * pisteLargeur;
            const couleurZone = estPiegeQuelconque ? '#E24C4C' : o.type === 'distracteur' ? '#E8A23D' : '#3DAA5C';
            if (!estLettreOuChiffre) {
              return (
                <View key={o.id} collapsable={false} ref={(r) => { if (r) objViewRefs.current[o.id] = r; else delete objViewRefs.current[o.id]; }} style={{ position: 'absolute', left: x - taille / 2, top: o.pos.y - taille / 2, alignItems: 'center', justifyContent: 'center' }}>
                  <View style={{
                    position: 'absolute', width: diametreZone, height: diametreZone, borderRadius: diametreZone / 2,
                    borderWidth: 3, borderColor: couleurZone, opacity: 0.85,
                  }} />
                  <Text style={{ fontSize: taille * 0.75 }}>
                    {o.type === 'piege' ? '🪨' : o.type === 'piege_mortel' ? '💀' : '🌀'}
                  </Text>
                </View>
              );
            }
            return (
              <View key={o.id} collapsable={false} ref={(r) => { if (r) objViewRefs.current[o.id] = r; else delete objViewRefs.current[o.id]; }} style={{ position: 'absolute', left: x - taille / 2, top: o.pos.y - taille / 2, width: taille, height: taille, alignItems: 'center', justifyContent: 'center' }}>
                <View style={{
                  position: 'absolute', width: diametreZone, height: diametreZone, borderRadius: diametreZone / 2,
                  borderWidth: 3, borderColor: couleurZone, opacity: 0.85,
                }} />
                <Text
                  style={{
                    fontSize: taille * (String(o.valeur).length <= 1 ? 0.62 : String(o.valeur).length === 2 ? 0.48 : 0.36),
                    fontWeight: '900', color: colors.mossDeep, width: taille * 0.86, textAlign: 'center',
                    textShadowColor: '#fff', textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 6,
                  }}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.5}
                >
                  {o.valeur}
                </Text>
              </View>
            );
          }
          return (
            <View key={o.id} collapsable={false} ref={(r) => { if (r) objViewRefs.current[o.id] = r; else delete objViewRefs.current[o.id]; }} style={{ position: 'absolute', left: x - taille / 2, top: o.pos.y - taille / 2, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{
                position: 'absolute', width: taille, height: taille, borderRadius: taille / 2,
                backgroundColor: '#fff', borderWidth: 2.5, borderColor: colors.gold,
              }} />
              <Text style={{ fontSize: taille * 0.5 }}>🪙</Text>
            </View>
          );
        })}

        <View ref={ballViewRef} collapsable={false} style={{ position: 'absolute', left: ballScreenX - BOULE_TAILLE / 2, top: joueurY - BOULE_TAILLE / 2, width: BOULE_TAILLE, height: BOULE_TAILLE, alignItems: 'center', justifyContent: 'center' }}>
          {/* Anneau de la vraie zone de contact de l'avatar (son propre
              rayon compte dans le calcul de collision, voir seuilCollision) -
              des que cet anneau touche celui d'un objet qui tombe, c'est un
              contact reel, sinon on peut passer a cote sans risque. */}
          <View
            style={{
              position: 'absolute', width: BOULE_TAILLE + 6, height: BOULE_TAILLE + 6, borderRadius: (BOULE_TAILLE + 6) / 2,
              borderWidth: 3, borderColor: '#2FA9E8', opacity: 0.9,
            }}
          />
          {boucliers > 0 && (
            <View
              style={{
                position: 'absolute', width: BOULE_TAILLE + 20, height: BOULE_TAILLE + 20, borderRadius: (BOULE_TAILLE + 20) / 2,
                borderWidth: 4, borderColor: '#2FA9E8', backgroundColor: 'rgba(94,200,242,0.30)',
              }}
            />
          )}
          {profil ? (
            <ProfilAvatarDisplay profil={profil} size={BOULE_TAILLE} style={{ borderWidth: 2, borderColor: '#fff' }} />
          ) : (
            <Text style={{ fontSize: BOULE_TAILLE }}>🔵</Text>
          )}
          {boucliers > 0 && (
            <Text style={{ position: 'absolute', top: -12, right: -14, fontSize: 22 }}>🛡️</Text>
          )}
        </View>

        <Text style={{ position: 'absolute', top: 6, right: 10, fontSize: 11, color: colors.ink, opacity: 0.5 }}>
          Pauses : {Math.max(0, pausesAutorisees - pausesUtilisees)} (double-tap)
        </Text>

        {effets.map((e) => (
          <EffetCapture
            key={e.id}
            x={e.x}
            y={e.y}
            bon={e.bon}
            onDone={() => setEffets((prev) => prev.filter((x) => x.id !== e.id))}
          />
        ))}

        {isPaused && (
          <Pressable
            onPress={() => setIsPaused(false)}
            style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(58,50,38,0.55)', alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={{ fontSize: 36 }}>⏸️</Text>
            <Text style={{ color: '#fff', fontWeight: '800', marginTop: 6 }}>Pause — touche l'écran pour reprendre</Text>
          </Pressable>
        )}
      </View>

      <View
        collapsable={false}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={(e) => onZoneDeplacementDebut(e.nativeEvent.pageX)}
        onResponderMove={(e) => onZoneDeplacementMouvement(e.nativeEvent.pageX)}
        onResponderRelease={onZoneDeplacementFin}
        onResponderTerminate={onZoneDeplacementFin}
        onResponderTerminationRequest={() => false}
        style={{
          width: pisteLargeur, height: 80, alignSelf: 'center', marginTop: 6,
          backgroundColor: '#E4DCC8', borderRadius: 14, alignItems: 'center', justifyContent: 'center',
        }}
      >
        <Text style={{ fontSize: 13, fontWeight: '700', color: colors.mossDeep, opacity: 0.6 }}>
          👆 Pose ton doigt ici et glisse ← →
        </Text>
      </View>
    </View>
  );
}

// ============================================================
// Navigation racine
// ============================================================
const Stack = createNativeStackNavigator();

export default function RootNavigator() {
  const [session, setSession] = useState(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    // L'app reste en portrait partout par defaut ; seul l'ecran de la
    // carte interactive passe temporairement en paysage (voir plus bas).
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
    // Plantages enregistres localement lors d'une session precedente
    // (appli fermee avant l'envoi), et detection d'une fermeture
    // anormale (y compris un plantage natif) via le repere de session :
    // envoyes maintenant, puis on marque cette nouvelle session active.
    (async () => {
      await verifierFermetureAnormalePrecedente();
      marquerRepereSession('actif');
      await envoyerErreursEnAttente();
    })();
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setChecking(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  if (checking) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.mossDeep} />
      </View>
    );
  }

  return (
    <GardienErreurs>
    <ExtraTimeProvider>
    <NavigationContainer onStateChange={mettreAJourContexteErreur}>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        {!session ? (
          <Stack.Screen name="Auth" component={AuthScreen} />
        ) : (
          <>
            <Stack.Screen name="ProfileSelect" component={ProfileSelectScreen} />
            <Stack.Screen name="SecurityAvatarCheck" component={SecurityAvatarCheckScreen} />
            <Stack.Screen name="SecurityAvatarSetup" component={SecurityAvatarSetupScreen} />
            <Stack.Screen name="WorldMap" component={WorldMapScreen} />
            <Stack.Screen name="Continent" component={SentierScreen} />
            <Stack.Screen name="PontDesLettres" component={gw(PontDesLettresScreen)} />
            <Stack.Screen name="SonsMagiques" component={gw(SonsMagiquesScreen)} />
            <Stack.Screen name="PommesDeLuma" component={gw(PommesDeLumaScreen)} />
            <Stack.Screen name="MemoireEtoiles" component={gw(MemoryScreen)} />
            <Stack.Screen name="CoffreSouvenirs" component={gw(CoffreSouvenirsScreen)} />
            <Stack.Screen name="MondeCapitales" component={gw(MondeCapitalesScreen)} />
            <Stack.Screen name="JeuIntrus" component={gw(JeuIntrusScreen)} />
            <Stack.Screen name="EmpreintesClairiere" component={gw(EmpreintesClairiereScreen)} />
            <Stack.Screen name="BalancePrairie" component={gw(BalancePrairieScreen)} />
            <Stack.Screen name="MarcheVillage" component={gw(MarcheVillageScreen)} />
            <Stack.Screen name="CachettesLuma" component={gw(CachettesLumaScreen)} />
            <Stack.Screen name="RondeLucioles" component={gw(RondeLuciolesScreen)} />
            <Stack.Screen name="TriVillage" component={gw(TriVillageScreen)} />
            <Stack.Screen name="PuzzleMoulin" component={gw(PuzzleMoulinScreen)} />
            <Stack.Screen name="FriseTemps" component={gw(FriseTempsScreen)} />
            <Stack.Screen name="CorpsHumain" component={gw(CorpsHumainScreen)} />
            <Stack.Screen name="IndicesJardin" component={gw(IndicesJardinScreen)} />
            <Stack.Screen name="LabyrintheGrotte" component={gw(LabyrintheGrotteScreen)} />
            <Stack.Screen name="ExpeditionMonde" component={gw(ExpeditionMondeScreen)} />
            <Stack.Screen name="MahjongSavoirs" component={gw(MahjongSavoirsScreen)} />
            <Stack.Screen name="CheminDizaines" component={gw(CheminDizainesScreen)} />
            <Stack.Screen name="BarresLuma" component={gw(BarresLumaScreen)} />
            <Stack.Screen name="BouleQuiRoule" component={gw(BouleQuiRouleScreen)} />
            <Stack.Screen name="MotsFleches" component={gw(MotsFlechesScreen)} />
            <Stack.Screen name="MotMystere" component={gw(MotMystereScreen)} />
            <Stack.Screen name="Recompenses" component={RecompensesScreen} />
            <Stack.Screen name="AjusterNiveaux" component={AjusterNiveauxScreen} />
            <Stack.Screen name="ReglagesParentaux" component={ReglagesParentauxScreen} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
    </ExtraTimeProvider>
    </GardienErreurs>
  );
}

// ============================================================
// Styles
// ============================================================
const styles = StyleSheet.create({
  authContainer: { flex: 1, backgroundColor: colors.cream, justifyContent: 'center', paddingHorizontal: 28 },
  authTitle: { fontSize: 28, fontWeight: '700', color: colors.mossDeep, textAlign: 'center', marginBottom: 4 },
  authSubtitle: { fontSize: 14, color: colors.ink, opacity: 0.6, textAlign: 'center', marginBottom: 32 },
  input: { backgroundColor: '#fff', borderRadius: 14, paddingHorizontal: 16, paddingVertical: 14, fontSize: 16, marginBottom: 12 },
  button: { backgroundColor: colors.gold, borderRadius: 999, paddingVertical: 14, alignItems: 'center', marginTop: 8 },
  buttonText: { fontWeight: '700', fontSize: 16, color: colors.ink },
  switchMode: { textAlign: 'center', marginTop: 18, color: colors.mossDeep, fontWeight: '600' },
  error: { color: '#EE4C4C', textAlign: 'center', marginBottom: 8, fontWeight: '600' },

  container: { flex: 1, backgroundColor: colors.cream, padding: 18, paddingTop: 48 },
  scrollContainer: { flexGrow: 1, backgroundColor: colors.cream, padding: 18, paddingTop: 48, paddingBottom: 60 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cream, padding: 24 },
  safetyCheckScreen: {
    flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cream, padding: 28,
  },
  safetyCheckTitle: { fontSize: 16, color: colors.ink, opacity: 0.7, textAlign: 'center', marginTop: 14 },
  safetyCheckQuestion: {
    fontSize: 22, fontWeight: '800', color: colors.mossDeep, textAlign: 'center', marginTop: 6, marginBottom: 14,
  },
  safetyCheckButtons: { width: '100%', gap: 14, marginTop: 24 },
  safetyCheckBtnHard: {
    backgroundColor: '#FBE6DC', borderRadius: 20, paddingVertical: 18, alignItems: 'center',
    borderWidth: 2, borderColor: '#F5B79A',
  },
  safetyCheckBtnOk: {
    backgroundColor: colors.sand, borderRadius: 20, paddingVertical: 18, alignItems: 'center',
    borderWidth: 2, borderColor: colors.mossSoft,
  },
  safetyCheckEmoji: { fontSize: 34, marginBottom: 6 },
  safetyCheckBtnText: { fontSize: 16, fontWeight: '700', color: colors.ink, textAlign: 'center' },
  streakRow: { flexDirection: 'row', justifyContent: 'center', gap: 4, marginBottom: 6 },
  streakStar: { fontSize: 20 },
  forcedPauseBanner: {
    backgroundColor: colors.sand, borderRadius: 14, padding: 12, marginBottom: 12, alignItems: 'center',
  },
  forcedPauseText: { color: colors.mossDeep, fontWeight: '700' },
  title: { fontSize: 20, fontWeight: '700', color: colors.mossDeep },
  back: { color: colors.mossDeep, fontWeight: '800', marginBottom: 16, fontSize: 34, paddingVertical: 4, paddingRight: 12 },
  backLabel: { color: colors.mossDeep, fontWeight: '700', marginBottom: 16, fontSize: 17, paddingVertical: 10, paddingRight: 12 },

  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 22, padding: 14, marginBottom: 12, gap: 14 },
  avatarCircle: { width: 58, height: 58, borderRadius: 29, backgroundColor: colors.sand, alignItems: 'center', justifyContent: 'center' },
  avatarEmoji: { fontSize: 28 },
  avatarPhoto: { width: 58, height: 58, borderRadius: 29 },
  avatarEditBadge: {
    position: 'absolute', bottom: -2, right: -2, backgroundColor: '#fff', borderRadius: 10,
    width: 20, height: 20, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: 'rgba(0,0,0,0.1)',
  },
  photoPickerCircle: {
    width: 84, height: 84, borderRadius: 42, backgroundColor: colors.sand,
    alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginBottom: 6,
    overflow: 'hidden', borderWidth: 2, borderColor: colors.mossSoft,
  },
  photoPickerImage: { width: 84, height: 84, borderRadius: 42 },
  photoPickerHint: { textAlign: 'center', color: colors.ink, opacity: 0.6, fontSize: 12, marginBottom: 14 },
  cardName: { fontSize: 17, fontWeight: '700', color: colors.mossDeep },
  cardSub: { fontSize: 13, opacity: 0.6, marginTop: 2 },
  chevron: { fontSize: 20, color: colors.blue, fontWeight: '700' },
  emptyText: { textAlign: 'center', opacity: 0.6, marginTop: 40, fontSize: 14 },
  addCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#C8BD9C', borderStyle: 'dashed', borderRadius: 22, padding: 14, gap: 8 },
  addPlus: { fontSize: 20, color: colors.mossDeep },
  addText: { fontWeight: '700', color: colors.mossDeep },

  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: colors.cream, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 22 },
  modalTitle: { fontSize: 18, fontWeight: '700', color: colors.mossDeep, marginBottom: 14 },
  label: { fontWeight: '700', color: colors.mossDeep, marginBottom: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  chip: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 999, backgroundColor: '#fff' },
  chipSelected: { backgroundColor: colors.mossSoft },
  chipText: { fontWeight: '600', color: colors.ink },
  chipTextSelected: { color: '#fff' },
  avatarGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 20 },
  avatarPickerSectionTitle: { fontWeight: '700', color: colors.ink, marginBottom: 8, marginTop: 4 },
  avatarTile: { width: 46, height: 46, borderRadius: 14, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'transparent' },
  avatarTileSelected: { borderColor: colors.gold, backgroundColor: colors.sand },
  cancelText: { textAlign: 'center', marginTop: 14, opacity: 0.6, fontWeight: '600' },

  mapHeader: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 26 },
  mapTopRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 },
  mapAvatarPhoto: { width: 40, height: 40, borderRadius: 20 },
  celebrationBanner: {
    flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#FFF3D6',
    borderRadius: 16, padding: 10, marginBottom: 10, borderWidth: 2, borderColor: '#F5D889',
  },
  celebrationText: { flex: 1, fontWeight: '700', color: colors.mossDeep },
  avatarInfoPhoto: { width: 84, height: 84, borderRadius: 42, alignSelf: 'center' },
  recompenseRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8,
    borderBottomWidth: 1, borderBottomColor: 'rgba(0,0,0,0.06)',
  },
  recompensePhoto: { width: 44, height: 44, borderRadius: 10 },
  recompenseDetailPhoto: { width: 200, height: 200, borderRadius: 20 },
  cachettesCell: {
    borderWidth: 1, borderColor: 'rgba(0,0,0,0.12)', backgroundColor: '#fff',
    alignItems: 'center', justifyContent: 'center',
  },
  recompenseNom: { fontWeight: '800', color: colors.ink },
  recompenseFait: { fontSize: 12, color: colors.ink, opacity: 0.7, marginTop: 2 },
  mapAvatar: { fontSize: 44 },
  mapSubtitle: { fontSize: 13, opacity: 0.6 },
  continentCard: {
    flexDirection: 'row', alignItems: 'center', borderRadius: 24, padding: 18, gap: 14,
    overflow: 'hidden', height: 148, borderWidth: 2, borderColor: 'rgba(0,0,0,0.05)',
  },
  continentEmoji: { fontSize: 44 },
  continentName: { fontSize: 18, fontWeight: '800', color: colors.ink },
  continentSub: { fontSize: 13, color: colors.ink, opacity: 0.6, marginTop: 2 },
  continentPageTitle: {
    fontSize: 20, fontWeight: '800', color: colors.ink, textAlign: 'center',
  },
  continentTitleRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 14,
  },
  continentTitleListenBtn: {
    width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(0,0,0,0.06)',
    alignItems: 'center', justifyContent: 'center',
  },
  continentBlob: {
    alignSelf: 'center', marginBottom: 8, borderRadius: 24,
    overflow: 'hidden', borderWidth: 2, borderColor: 'rgba(0,0,0,0.08)',
  },
  mapCredit: { fontSize: 10, color: colors.ink, opacity: 0.35, textAlign: 'center', marginBottom: 14 },
  // La nouvelle carte est deja tres verticale (plus haute que 9/16), donc
  // plus besoin de cadre artificiel : on l'affiche a sa taille naturelle,
  // juste un peu retrecie pour laisser respirer la barre du haut.
  campagneMapBleed: { marginHorizontal: -6, marginBottom: 6, alignItems: 'center' },
  campagneMapBox: { width: '92%', aspectRatio: CAMPAGNE_MAP_ASPECT, overflow: 'hidden' },
  campagneMapInner: { width: '100%', height: '100%' },
  campagneMapImage: { width: '100%', height: '100%' },
  campagnePin: {
    position: 'absolute', width: 60, height: 60, marginLeft: -30, marginTop: -30,
    alignItems: 'center', justifyContent: 'center', borderRadius: 30,
    backgroundColor: 'rgba(255,255,255,0.001)',
  },
  campagnePinEmoji: { fontSize: 1, opacity: 0 },
  // Grille des jeux sous l'illustration du theme - flux normal (pas de
  // positionnement absolu), autant de cartes que necessaire, l'ecran
  // defile s'il y en a beaucoup. Remplace l'ancien systeme de poses en %
  // sur l'image, source de chevauchements et de cartes coupees.
  gameGrid: {
    flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center',
    gap: 10, paddingHorizontal: 8, marginTop: 4,
  },
  barresLumaRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff',
    borderRadius: 16, padding: 12, borderWidth: 2, borderColor: 'rgba(0,0,0,0.08)',
  },
  barresLumaLabel: { fontSize: 20, fontWeight: '800', color: colors.ink, width: 24, textAlign: 'center' },
  balancePlateau: {
    alignItems: 'center', backgroundColor: '#fff', borderRadius: 16, padding: 12,
    borderWidth: 2, borderColor: 'rgba(0,0,0,0.08)', minWidth: 110, minHeight: 90, justifyContent: 'center', gap: 4,
  },
  balancePlateauLabel: { fontSize: 18, fontWeight: '800', color: colors.ink, marginTop: 2 },
  balanceAssiette: {
    alignItems: 'center', backgroundColor: '#fff', borderRadius: 18,
    width: 118, minHeight: 70, borderWidth: 3, paddingHorizontal: 8, paddingVertical: 8,
  },
  dizainesBadge: {
    backgroundColor: '#fff', borderRadius: 16, paddingVertical: 6, paddingHorizontal: 12,
    borderWidth: 2, borderColor: 'rgba(0,0,0,0.1)',
  },
  dizainesBadgeText: { fontWeight: '800', fontSize: 15, color: colors.ink },
  gridCard: {
    width: 104, alignItems: 'center', backgroundColor: '#fff',
    borderRadius: 14, paddingVertical: 8, paddingHorizontal: 6,
    borderWidth: 2, borderColor: 'rgba(0,0,0,0.1)', marginBottom: 4,
  },
  paysMarker: {
    position: 'absolute', width: 102, alignItems: 'center', backgroundColor: '#fff',
    borderRadius: 14, paddingVertical: 6, paddingHorizontal: 6,
    borderWidth: 2, borderColor: 'rgba(0,0,0,0.1)', marginLeft: -51, marginTop: -36,
  },
  paysMarkerLocked: { opacity: 0.6 },
  paysMarkerTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%' },
  paysMarkerIcon: { fontSize: 18 },
  paysMarkerText: { fontSize: 11, fontWeight: '800', color: colors.ink, textAlign: 'center', lineHeight: 13, marginTop: 2 },
  paysMarkerLock: { position: 'absolute', top: -6, right: -6, fontSize: 11 },
  paysMarkerNiveauBadge: {
    backgroundColor: colors.mossDeep, borderRadius: 8, paddingHorizontal: 5, paddingVertical: 1,
    borderWidth: 1, borderColor: '#fff',
  },
  paysMarkerNiveauText: { fontSize: 8, fontWeight: '800', color: '#fff' },
  paysMarkerListenBtn: {
    marginTop: 3, width: 22, height: 22, borderRadius: 11,
    backgroundColor: 'rgba(0,0,0,0.06)', alignItems: 'center', justifyContent: 'center',
  },
  paysVide: {
    position: 'absolute', width: 12, height: 12, borderRadius: 6, marginLeft: -6, marginTop: -6,
    backgroundColor: 'rgba(255,255,255,0.5)', borderWidth: 2, borderColor: 'rgba(255,255,255,0.8)',
    borderStyle: 'dashed',
  },
  gameCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 22, padding: 16, gap: 14 },
  gameIcon: { fontSize: 32 },
  gameName: { fontSize: 16, fontWeight: '700', color: colors.mossDeep },
  gameCompetence: { fontSize: 12, opacity: 0.6, textTransform: 'capitalize' },
  soon: { fontSize: 11, opacity: 0.5, fontStyle: 'italic' },

  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  gameTitle: { fontSize: 16, fontWeight: '700', color: colors.mossDeep },
  roundLabel: { fontSize: 13, opacity: 0.6, fontWeight: '600' },
  prompt: { alignItems: 'center', marginBottom: 24 },
  gameScreenScroll: { flexGrow: 1, backgroundColor: colors.cream, padding: 18, paddingTop: 28, paddingBottom: 30 },
  promptZone: { alignItems: 'center', marginBottom: 14 },
  answerZone: {
    backgroundColor: '#fff', borderRadius: 22, padding: 16, marginTop: 8,
    borderWidth: 2, borderColor: 'rgba(0,0,0,0.06)',
  },
  answerZoneLabel: {
    fontSize: 12, fontWeight: '800', color: colors.mossDeep, opacity: 0.6,
    textAlign: 'center', marginBottom: 10, textTransform: 'uppercase', letterSpacing: 0.5,
  },
  icon: { fontSize: 56, marginBottom: 8 },
  listenButton: { backgroundColor: '#fff', borderRadius: 999, paddingVertical: 10, paddingHorizontal: 18, marginBottom: 10 },
  listenText: { fontWeight: '700', color: colors.mossDeep },
  modelBox: {
    minWidth: 64, height: 64, paddingHorizontal: 12, borderRadius: 18,
    backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center',
    borderWidth: 3, borderColor: colors.gold, flexShrink: 0,
  },
  modelText: { fontSize: 26, fontWeight: '800', color: colors.mossDeep },
  slots: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', justifyContent: 'center' },
  slot: {
    minWidth: 42, height: 48, borderBottomWidth: 4, borderBottomColor: colors.mossSoft,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, flexShrink: 0,
  },
  slotText: { fontSize: 20, fontWeight: '800', color: colors.mossDeep },
  feedback: { textAlign: 'center', fontWeight: '800', fontSize: 16, marginBottom: 12 },
  feedbackSuccess: { color: colors.success },
  feedbackError: { color: colors.error },
  stonesWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, justifyContent: 'center' },
  stone: {
    minWidth: 64, minHeight: 64, paddingHorizontal: 16, paddingTop: 22, paddingBottom: 8, borderRadius: 16,
    alignItems: 'center', justifyContent: 'center', flexShrink: 0,
    borderWidth: 2, borderColor: 'rgba(0,0,0,0.08)',
  },
  stoneUsed: { backgroundColor: colors.mossSoft, opacity: 0.45, borderColor: 'transparent' },
  stoneText: { fontSize: 18, fontWeight: '800', color: colors.ink },
  stoneListenBtn: {
    position: 'absolute', top: 2, right: 2, width: 20, height: 20, borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.8)', alignItems: 'center', justifyContent: 'center',
  },
  endEmoji: { fontSize: 48, marginBottom: 12 },
  endTitle: { fontSize: 22, fontWeight: '700', color: colors.mossDeep, marginBottom: 8 },
  endText: { fontSize: 15, opacity: 0.7, marginBottom: 24, textAlign: 'center' },
  rankUpBox: { backgroundColor: colors.gold, borderRadius: 18, padding: 16, marginBottom: 16, alignItems: 'center' },
  rankUpTitle: { fontWeight: '800', color: colors.ink, marginBottom: 6 },
  rankUpPhoto: { width: 200, height: 200, borderRadius: 24, marginBottom: 10, borderWidth: 3, borderColor: '#fff' },
  rankUpAvatar: { fontSize: 20, fontWeight: '700', color: colors.ink, marginBottom: 8 },
  rewardBox: { backgroundColor: '#fff', borderRadius: 18, padding: 16, marginBottom: 16, alignItems: 'center', borderWidth: 2, borderColor: colors.gold },
  rewardTitle: { fontWeight: '800', color: colors.mossDeep, marginBottom: 6 },
  rewardText: { color: colors.ink, textAlign: 'center' },
  visualRow: { fontSize: 24, marginBottom: 10, textAlign: 'center', lineHeight: 34, paddingHorizontal: 4 },
  promptText: { fontSize: 17, fontWeight: '700', color: colors.mossDeep, textAlign: 'center', marginBottom: 10 },
  readingBox: { backgroundColor: '#fff', borderRadius: 16, padding: 16, marginBottom: 12, borderWidth: 2, borderColor: colors.sand },
  readingText: { fontSize: 18, color: colors.ink, textAlign: 'center', lineHeight: 26 },
  memoryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'center' },
  memoryCard: {
    width: 78, height: 78, borderRadius: 14, backgroundColor: colors.mossSoft,
    alignItems: 'center', justifyContent: 'center',
  },
  memoryCardFlipped: { backgroundColor: '#fff', borderWidth: 2, borderColor: colors.gold },
  memoryEmoji: { fontSize: 32 },
  memoryWord: { fontSize: 13, fontWeight: '800', color: colors.mossDeep, textAlign: 'center', paddingHorizontal: 4 },
  simonGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, justifyContent: 'center', marginTop: 10 },
  simonTile: { width: 120, height: 120, borderRadius: 24 },
  simonTileActive: { transform: [{ scale: 1.05 }], shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 8, elevation: 6 },
  triPool: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'center', marginBottom: 20 },
  triItem: {
    minWidth: 64, minHeight: 64, maxWidth: '46%', borderRadius: 16, backgroundColor: '#fff',
    alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'rgba(0,0,0,0.08)',
    paddingHorizontal: 10, paddingVertical: 8,
  },
  triItemSelected: { borderColor: colors.gold, borderWidth: 3, backgroundColor: colors.gold + '33' },
  triItemText: { fontWeight: '700', color: colors.ink, textAlign: 'center' },
  triCategories: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'center' },
  triCategoryBox: {
    minWidth: 120, paddingTop: 26, paddingBottom: 16, paddingHorizontal: 14, borderRadius: 18,
    backgroundColor: colors.mossSoft, alignItems: 'center', justifyContent: 'center',
  },
  triCategoryText: { fontSize: 15, fontWeight: '800', color: '#fff', textAlign: 'center' },
  triCategoryListenBtn: {
    position: 'absolute', top: 4, right: 4, width: 22, height: 22, borderRadius: 11,
    backgroundColor: 'rgba(255,255,255,0.85)', alignItems: 'center', justifyContent: 'center',
  },
  puzzleGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, justifyContent: 'center', marginTop: 10, paddingHorizontal: 6 },
  puzzlePiece: {
    minWidth: 96, height: 92, borderRadius: 16, backgroundColor: colors.sand,
    alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'rgba(0,0,0,0.08)',
    paddingHorizontal: 12, flexGrow: 1, maxWidth: '46%',
  },
  puzzlePieceDone: { backgroundColor: colors.success, borderColor: colors.success },
  puzzlePieceWrong: { backgroundColor: colors.error, borderColor: colors.error },
  puzzlePieceText: { fontSize: 28, fontWeight: '800', color: '#fff', textAlign: 'center' },
  friseTrack: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6, marginVertical: 8 },
  friseDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.sand },
  friseDotDone: { backgroundColor: colors.mossSoft },
  friseGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'center', marginTop: 10 },
  friseEvent: {
    width: 96, minHeight: 88, borderRadius: 16, backgroundColor: colors.mossDeep,
    alignItems: 'center', justifyContent: 'center', paddingTop: 24, paddingHorizontal: 8, paddingBottom: 8, gap: 4,
    borderWidth: 3, borderColor: colors.mossDeep,
  },
  friseEventDone: { backgroundColor: colors.success, borderColor: colors.success },
  friseEventWrong: { backgroundColor: colors.error, borderColor: colors.error },
  friseEventIcon: { fontSize: 26 },
  friseEventText: { fontSize: 11, fontWeight: '700', color: '#fff', textAlign: 'center' },
  friseEventListenBtn: {
    position: 'absolute', top: 2, right: 2, width: 20, height: 20, borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.8)', alignItems: 'center', justifyContent: 'center',
  },
  optionButton: {
    width: '46%', minHeight: 96, paddingHorizontal: 12, paddingTop: 32, paddingBottom: 10, borderRadius: 20,
    alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'rgba(0,0,0,0.08)',
  },
  optionListenBtn: {
    position: 'absolute', top: 6, right: 6, width: 30, height: 30, borderRadius: 15,
    backgroundColor: 'rgba(255,255,255,0.75)', alignItems: 'center', justifyContent: 'center',
  },
  // Pour les grands emoji seuls (qui remplissent tout le centre de la case),
  // le micro en haut a droite chevauche souvent le dessin - on le decale
  // en bas a droite, ou l'emoji laisse generalement plus de place.
  optionListenBtnBas: { top: undefined, bottom: 6 },
  optionCorrect: { backgroundColor: colors.success, borderColor: colors.success },
  optionWrong: { backgroundColor: colors.error, borderColor: colors.error },
  optionText: { fontSize: 22, fontWeight: '800', color: colors.ink, textAlign: 'center' },
  optionTextIcon: { fontSize: 44 },
  rewardForm: { backgroundColor: '#fff', borderRadius: 18, padding: 16, marginTop: 16 },
  rewardRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 14, padding: 12, marginBottom: 8 },
  rewardRowTitle: { fontWeight: '700', color: colors.mossDeep },
  rewardRowSub: { fontSize: 12, opacity: 0.6, marginTop: 2 },
  checkbox: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: colors.mossSoft, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  checkboxChecked: { backgroundColor: colors.mossSoft },
  endScroll: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cream, padding: 24, paddingTop: 60 },
  ficheBox: { backgroundColor: '#fff', borderRadius: 20, padding: 18, marginBottom: 16, alignItems: 'center', width: '100%', borderWidth: 2, borderColor: colors.mossSoft },
  ficheTitle: { fontSize: 18, fontWeight: '800', color: colors.mossDeep, marginBottom: 8 },
  ficheLine: { fontSize: 14, color: colors.ink, marginBottom: 4, textAlign: 'center' },
  ficheFait: { fontSize: 14, color: colors.mossDeep, fontWeight: '700', marginTop: 8, textAlign: 'center' },
  heroBanner: {
    alignItems: 'center', backgroundColor: VIVID.sky, borderRadius: 28,
    paddingVertical: 20, paddingHorizontal: 16, marginBottom: 20,
  },
  heroDuo: { flexDirection: 'row', gap: 18, marginBottom: 10 },
  profileHero: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 18 },
  guideRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 18 },
  gameCharacter: { alignItems: 'center', marginBottom: 4 },
  confettiContainer: {
    position: 'absolute', top: '30%', left: '50%', width: 1, height: 1, zIndex: 50,
  },
  confettiParticle: { position: 'absolute', fontSize: 26, left: -13, top: -13 },
  speechBubble: {
    backgroundColor: '#fff', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10,
    maxWidth: 220, borderWidth: 2, borderColor: VIVID.orangeDark,
  },
  speechBubbleText: { color: colors.ink, fontWeight: '700', fontSize: 13, textAlign: 'center' },
  speechBubbleTail: {
    position: 'absolute', left: -8, top: '50%', marginTop: -6,
    width: 0, height: 0, borderTopWidth: 6, borderBottomWidth: 6, borderRightWidth: 8,
    borderTopColor: 'transparent', borderBottomColor: 'transparent', borderRightColor: VIVID.orangeDark,
  },
  characterRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  parentButtonSmall: {
    position: 'absolute', top: 48, right: 20, zIndex: 10,
    width: 40, height: 40, borderRadius: 20, backgroundColor: colors.mossDeep,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 4, elevation: 3,
  },
  parentButtonInline: {
    alignSelf: 'center', marginTop: 16,
    width: 40, height: 40, borderRadius: 20, backgroundColor: colors.mossDeep,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 4, elevation: 3,
  },
  parentButtonSmallText: { color: '#fff', fontWeight: '800', fontSize: 16 },
  versionTag: { textAlign: 'center', fontSize: 11, color: colors.ink, opacity: 0.35, marginTop: 16 },
  profilManageBox: {
    backgroundColor: '#fff', borderRadius: 16, padding: 14, marginTop: 10,
    borderWidth: 1, borderColor: 'rgba(0,0,0,0.06)',
  },
  profilManageName: { fontWeight: '800', color: colors.ink, fontSize: 15 },
  profilManageActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  profilActionBtn: {
    backgroundColor: colors.cream, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 10,
  },
  profilActionText: { fontSize: 12, fontWeight: '700', color: colors.mossDeep },
  progressionPanel: { marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: 'rgba(0,0,0,0.08)' },
  progressionRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  progressionIcon: { fontSize: 16, width: 20 },
  progressionNom: { fontSize: 12, color: colors.ink, width: 88 },
  progressionGauge: { flexDirection: 'row', gap: 2, flex: 1 },
  progressionSegment: { flex: 1, height: 10, borderRadius: 3, backgroundColor: colors.sand },
  progressionSegmentFull: { backgroundColor: colors.mossSoft },
  progressionNote: { fontSize: 11, fontWeight: '800', color: colors.mossDeep, width: 30, textAlign: 'right' },
  progressionAdjustBtn: {
    width: 24, height: 24, borderRadius: 12, backgroundColor: colors.sand,
    alignItems: 'center', justifyContent: 'center', marginLeft: 4,
  },
  progressionAdjustText: { fontSize: 15, fontWeight: '800', color: colors.ink },
  settingsButton: {
    backgroundColor: colors.mossDeep, borderRadius: 999, paddingVertical: 14,
    alignItems: 'center', marginTop: 18,
  },
  settingsButtonText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  settingsLinkText: { color: colors.mossDeep, fontWeight: '700', opacity: 0.8 },
  gaugeRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8 },
  gaugeButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.gold, alignItems: 'center', justifyContent: 'center' },
  gaugeButtonText: { fontSize: 22, fontWeight: '800', color: colors.ink },
  gaugeTrack: { flex: 1, height: 16, borderRadius: 8, backgroundColor: '#EEE', overflow: 'hidden' },
  gaugeFill: { height: '100%', backgroundColor: colors.mossSoft, borderRadius: 8 },
  gaugeValue: { textAlign: 'center', fontWeight: '700', color: colors.mossDeep, marginBottom: 8 },
  memoCategoryBox: {
    backgroundColor: '#fff', borderRadius: 16, padding: 14, marginTop: 12,
    borderWidth: 1, borderColor: 'rgba(0,0,0,0.06)',
  },
  memoCategoryTitle: { fontWeight: '800', color: colors.mossDeep, marginBottom: 8 },
  memoEmptyText: { color: colors.ink, opacity: 0.5, fontSize: 13, marginBottom: 8 },
  memoRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  memoPlayButton: {
    width: 32, height: 32, borderRadius: 16, backgroundColor: colors.sand,
    alignItems: 'center', justifyContent: 'center',
  },
  memoRowText: { flex: 1, color: colors.ink, fontSize: 13 },
  addMemoButton: {
    borderWidth: 2, borderColor: colors.mossSoft, borderStyle: 'dashed', borderRadius: 12,
    paddingVertical: 10, alignItems: 'center', marginTop: 4,
  },
  addMemoButtonText: { color: colors.mossDeep, fontWeight: '700' },
  helperText: { fontSize: 12, opacity: 0.6, color: colors.ink, marginBottom: 10 },
  timeGaugeBox: { marginBottom: 14 },
  timeGaugeText: { fontSize: 12, fontWeight: '700', color: colors.mossDeep, marginBottom: 4 },
  blockedBanner: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', borderRadius: 18, padding: 14, marginBottom: 14, borderWidth: 2, borderColor: colors.error },
  blockedText: { color: colors.ink, fontWeight: '600', marginBottom: 6 },
  blockedLink: { color: colors.blue, fontWeight: '800' },
  gameCardLocked: { opacity: 0.5 },
  liveGaugeBox: { marginBottom: 14 },
  liveGaugeCompactRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  gaugeTrackCompact: { flex: 1, height: 10, borderRadius: 5, backgroundColor: '#EEE', overflow: 'hidden' },
  liveGaugeTextCompact: { fontSize: 11, fontWeight: '800', color: colors.mossDeep },
  liveGaugeText: { fontSize: 13, fontWeight: '800', color: colors.mossDeep, textAlign: 'center', marginTop: 4 },
  timeUpBox: { backgroundColor: '#fff', borderRadius: 16, padding: 14, marginBottom: 14, borderWidth: 2, borderColor: colors.error },
  timeUpText: { color: colors.ink, fontWeight: '700', textAlign: 'center' },
});
