const profileDialog = document.getElementById('profileDialog');
const profileButton = document.getElementById('profileButton');
const profileForm = document.getElementById('profileForm');
const profileName = document.getElementById('profileName');
const profilePhoto = document.getElementById('profilePhoto');
const profileStatus = document.getElementById('profileStatus');
const profileItems = document.getElementById('profileItems');
const profileSectionButtons = [...document.querySelectorAll('[data-profile-section]')];

const profileSections = {
  pins: { key: 'pins', empty: 'Ты ещё не опубликовал ни одного пина.' },
  likes: { key: 'pins', empty: 'Здесь появятся пины, которым ты поставишь лайк.' },
  boards: { key: 'boards', empty: 'У тебя пока нет персональных коллекций.' }
};
let profileListVersion = 0;

function paintProfileAvatar(element, user) {
  const initials = (user?.displayName || '').trim().split(/\s+/).slice(0, 2)
    .map((part) => Array.from(part)[0] || '').join('').toUpperCase();
  element.textContent = initials;
  if (!user?.avatarUrl) return;
  const image = document.createElement('img');
  image.alt = '';
  image.addEventListener('load', () => {
    if (element.dataset.avatar === user.avatarUrl) element.replaceChildren(image);
  }, { once: true });
  element.dataset.avatar = user.avatarUrl;
  image.src = user.avatarUrl;
}

function refreshProfileAvatars() {
  for (const id of ['headerAvatar', 'dialogAvatar']) {
    const element = document.getElementById(id);
    delete element.dataset.avatar;
    paintProfileAvatar(element, currentUser);
  }
}

function setProfileStatus(message, success = false) {
  profileStatus.textContent = message;
  profileStatus.className = message ? 'check-result ' + (success ? 'approved' : 'rejected') : 'hidden';
}

async function loadProfileSection(section) {
  const version = ++profileListVersion;
  for (const button of profileSectionButtons) {
    button.classList.toggle('active', button.dataset.profileSection === section);
    button.setAttribute('aria-pressed', String(button.dataset.profileSection === section));
  }
  profileItems.textContent = 'Загрузка…';
  try {
    const response = await apiFetch('/api/users/me/' + section);
    const data = await response.json();
    if (version !== profileListVersion || !profileDialog.open) return;
    if (!response.ok) throw new Error(data.reason);
    const config = profileSections[section];
    const items = data[config.key];
    if (!items.length) {
      profileItems.textContent = config.empty;
      return;
    }

    const list = document.createElement('ul');
    for (const item of items) {
      const row = document.createElement('li');
      row.textContent = item.title;
      if (section === 'boards') {
        row.textContent += ' · Пинов: ' + item.pinIds.length;
      } else if (section === 'pins' && item.status !== 'approved') {
        row.textContent += item.status === 'pending' ? ' · На проверке' : ' · Скрыт модерацией';
      }
      list.append(row);
    }
    profileItems.replaceChildren(list);
  } catch {
    if (version === profileListVersion && profileDialog.open) {
      profileItems.textContent = 'Не удалось загрузить список. Нажми на вкладку, чтобы повторить.';
    }
  }
}

profileButton.addEventListener('click', () => {
  if (!currentUser || profileDialog.open) return;
  profileForm.reset();
  profileName.value = currentUser.displayName;
  setProfileStatus('');
  refreshProfileAvatars();
  profileDialog.showModal();
  loadProfileSection('pins');
});

document.getElementById('closeProfileButton').addEventListener('click', () => profileDialog.close());
profileDialog.addEventListener('close', () => { profileListVersion += 1; });
for (const button of profileSectionButtons) {
  button.addEventListener('click', () => loadProfileSection(button.dataset.profileSection));
}

profileForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const token = authToken;
  const submit = profileForm.querySelector('[type="submit"]');
  const data = new FormData();
  if (profileName.value.trim() !== currentUser.displayName) data.append('displayName', profileName.value);
  if (profilePhoto.files[0]) data.append('avatar', profilePhoto.files[0]);
  if (![...data.keys()].length) {
    setProfileStatus('Имя и фото уже сохранены.', true);
    return;
  }
  submit.disabled = true;
  try {
    const response = await apiFetch('/api/users/me', { method: 'PATCH', body: data });
    const result = await response.json();
    if (authToken !== token) return;
    if (!response.ok) {
      setProfileStatus(result.reason || 'Не удалось сохранить профиль.');
      return;
    }
    currentUser = result.user;
    profileName.value = result.user.displayName;
    profilePhoto.value = '';
    syncRoleUI();
    setProfileStatus('Профиль сохранён.', true);
  } catch {
    if (authToken === token) setProfileStatus('Не удалось связаться с сервером.');
  } finally {
    submit.disabled = false;
  }
});

document.addEventListener('rubin-profile-update', () => {
  if (!currentUser && profileDialog.open) profileDialog.close();
  refreshProfileAvatars();
});
refreshProfileAvatars();
