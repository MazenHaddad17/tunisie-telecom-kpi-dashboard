import { useState, useEffect } from 'react';
import { User, Lock } from "lucide-react";
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { NotificationModal } from './NotificationModal';
import api from '../lib/api';

interface UserData {
  id: number;
  email: string;
  first_name: string;
  last_name: string;
  role: string;
}

export function Settings() {
  const [user, setUser] = useState<UserData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formData, setFormData] = useState({
    first_name: '',
    last_name: '',
    email: '',
    password: '',
    confirm_password: ''
  });

  const [notification, setNotification] = useState<{
    isOpen: boolean;
    type: 'success' | 'error' | 'warning' | 'info';
    title: string;
    message: string;
  }>({ isOpen: false, type: 'success', title: '', message: '' });

  useEffect(() => {
    // Get user data from localStorage
    const userData = localStorage.getItem("user");
    if (userData) {
      const parsedUser = JSON.parse(userData);
      setUser(parsedUser);
      setFormData({
        first_name: parsedUser.first_name,
        last_name: parsedUser.last_name,
        email: parsedUser.email,
        password: '',
        confirm_password: ''
      });
    }
    setLoading(false);
  }, []);

  const handleProfileUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    setSaving(true);
    try {
      const data: any = {
        first_name: formData.first_name,
        last_name: formData.last_name,
        email: formData.email
      };

      if (formData.password) {
        if (formData.password !== formData.confirm_password) {
          setNotification({
            isOpen: true,
            type: 'error',
            title: 'Password Error',
            message: 'Passwords do not match',
          });
          return;
        }
        data.password = formData.password;
      }

      const response = await api.put(`users/${user.id}/`, data);
      
      // Update localStorage with new user data
      const updatedUser = {
        ...user,
        first_name: formData.first_name,
        last_name: formData.last_name,
        email: formData.email
      };
      localStorage.setItem('user', JSON.stringify(updatedUser));
      setUser(updatedUser);

      // Clear password fields
      setFormData({
        ...formData,
        password: '',
        confirm_password: ''
      });

      setNotification({
        isOpen: true,
        type: 'success',
        title: 'Success',
        message: 'Profile updated successfully',
      });
    } catch (error: any) {
      console.error('Error updating profile:', error);
      setNotification({
        isOpen: true,
        type: 'error',
        title: 'Update Failed',
        message: error.response?.data?.error || 'Error updating profile',
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="flex justify-center items-center h-64">Loading...</div>;
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-20">
      {/* Profile Settings */}
      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-border dark:border-slate-700 p-6">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 bg-gradient-to-br from-blue-500 to-blue-600 rounded-lg flex items-center justify-center">
            <User className="w-5 h-5 text-white" />
          </div>
          <div>
            <h2 className="dark:text-white">Profile Settings</h2>
            <p className="text-sm text-muted-foreground dark:text-slate-400">Manage your account information</p>
          </div>
        </div>

        <form className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="firstName" className="dark:text-slate-300">First Name</Label>
              <Input
                id="firstName"
                type="text"
                value={formData.first_name}
                onChange={(e) => setFormData({...formData, first_name: e.target.value})}
                className="dark:bg-slate-700 dark:border-slate-600 dark:text-white"
                required
              />
            </div>
            <div>
              <Label htmlFor="lastName" className="dark:text-slate-300">Last Name</Label>
              <Input
                id="lastName"
                type="text"
                value={formData.last_name}
                onChange={(e) => setFormData({...formData, last_name: e.target.value})}
                className="dark:bg-slate-700 dark:border-slate-600 dark:text-white"
                required
              />
            </div>
          </div>
          <div>
            <Label htmlFor="email" className="dark:text-slate-300">Email Address</Label>
            <Input
              id="email"
              type="email"
              value={formData.email}
              onChange={(e) => setFormData({...formData, email: e.target.value})}
              className="dark:bg-slate-700 dark:border-slate-600 dark:text-white"
              required
            />
          </div>
        </form>
      </div>

      {/* Security Settings */}
      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-border dark:border-slate-700 p-6">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 bg-gradient-to-br from-red-500 to-red-600 rounded-lg flex items-center justify-center">
            <Lock className="w-5 h-5 text-white" />
          </div>
          <div>
            <h2 className="dark:text-white">Security</h2>
            <p className="text-sm text-muted-foreground dark:text-slate-400">Manage your password and security settings</p>
          </div>
        </div>

        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="password" className="dark:text-slate-300">New Password (optional)</Label>
              <Input
                id="password"
                type="password"
                value={formData.password}
                onChange={(e) => setFormData({...formData, password: e.target.value})}
                className="dark:bg-slate-700 dark:border-slate-600 dark:text-white"
              />
            </div>
            <div>
              <Label htmlFor="confirm_password" className="dark:text-slate-300">Confirm New Password</Label>
              <Input
                id="confirm_password"
                type="password"
                value={formData.confirm_password}
                onChange={(e) => setFormData({...formData, confirm_password: e.target.value})}
                className="dark:bg-slate-700 dark:border-slate-600 dark:text-white"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Save Changes Button at Bottom */}
      <div className="flex justify-end gap-3 py-6 border-t border-border dark:border-slate-700">
        <Button 
          type="button"
          onClick={handleProfileUpdate}
          disabled={saving}
          className="bg-gradient-to-r from-blue-500 to-blue-600 hover:shadow-lg text-white"
        >
          {saving ? 'Saving...' : 'Save Changes'}
        </Button>
      </div>

      <NotificationModal
        isOpen={notification.isOpen}
        type={notification.type}
        title={notification.title}
        message={notification.message}
        onClose={() => setNotification({ ...notification, isOpen: false })}
        autoCloseDelay={notification.type === 'success' ? 3000 : undefined}
      />
    </div>
  );
}
