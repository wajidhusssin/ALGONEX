import React, { useEffect, useState } from 'react';

const AVATAR_KEY = 'algonex-trader-avatar';

type ProfileAvatarProps = { className?: string; imageClassName?: string; alt?: string };

export const ProfileAvatar: React.FC<ProfileAvatarProps> = ({
  className = 'h-8 w-8',
  imageClassName = 'h-full w-full object-cover',
  alt = 'Account profile photo',
}) => {
  const [photo, setPhoto] = useState(() => typeof window !== 'undefined' ? window.localStorage.getItem(AVATAR_KEY) || '' : '');

  useEffect(() => {
    const syncPhoto = () => setPhoto(window.localStorage.getItem(AVATAR_KEY) || '');
    window.addEventListener('algonex-avatar-change', syncPhoto);
    window.addEventListener('storage', syncPhoto);
    return () => {
      window.removeEventListener('algonex-avatar-change', syncPhoto);
      window.removeEventListener('storage', syncPhoto);
    };
  }, []);

  return (
    <span className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-200 text-xs font-bold text-slate-700 dark:bg-[#26364b] dark:text-white ${className}`}>
      {photo ? <img src={photo} alt={alt} className={imageClassName} /> : 'WT'}
    </span>
  );
};
