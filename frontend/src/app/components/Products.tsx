import { useEffect, useState, type FormEvent } from 'react';
import { Edit, Folder, Package, Plus, Trash2, TrendingUp } from 'lucide-react';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from './ui/dialog';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';
import { NotificationModal } from './NotificationModal';
import { ConfirmModal } from './ConfirmModal';
import api from '../lib/api';

interface EntityRef {
  id: number;
  name: string;
}

interface ProductGroup {
  id: number;
  name: string;
  product_count?: number;
  products?: EntityRef[];
}

interface Product {
  id: number;
  name: string;
  groups: EntityRef[];
}

interface MonthlyGoal {
  id: number;
  product_group: EntityRef;
  year: number;
  month: number;
  goal_quantity: number;
}

interface GroupedMonthlyGoals {
  product_group: EntityRef;
  goals: MonthlyGoal[];
}

interface GoalForm {
  product_group_id: string;
  year: number;
  month: number;
  goal_quantity: number;
}

interface BatchGoalForm {
  product_group_id: string;
  year: string;
  month: string;
  goal_quantity: string;
}

interface ApiErrorLike {
  message?: string;
  response?: {
    data?: {
      error?: string;
      message?: string;
    };
  };
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const INITIAL_VISIBLE_GOALS_PER_GROUP = 5;

const createEmptyGoalForm = (): GoalForm => ({
  product_group_id: '',
  year: new Date().getFullYear(),
  month: new Date().getMonth() + 1,
  goal_quantity: 0,
});

const createEmptyBatchGoal = (): BatchGoalForm => ({
  product_group_id: '',
  year: '',
  month: '',
  goal_quantity: '',
});

function isPositiveIntegerString(value: string) {
  return /^\d+$/.test(value.trim()) && Number.parseInt(value, 10) > 0;
}

function getApiErrorMessage(error: unknown, fallback: string) {
  if (typeof error === 'object' && error !== null) {
    const apiError = error as ApiErrorLike;
    return apiError.response?.data?.error || apiError.response?.data?.message || apiError.message || fallback;
  }

  return fallback;
}

function getMonthName(month: number) {
  return MONTH_NAMES[month - 1] ?? `Month ${month}`;
}

function groupMonthlyGoals(goals: MonthlyGoal[]) {
  const grouped = new Map<number, GroupedMonthlyGoals>();

  for (const goal of goals) {
    const existingGroup = grouped.get(goal.product_group.id);
    if (existingGroup) {
      existingGroup.goals.push(goal);
      continue;
    }

    grouped.set(goal.product_group.id, {
      product_group: goal.product_group,
      goals: [goal],
    });
  }

  return Array.from(grouped.values())
    .map((group) => ({
      ...group,
      goals: [...group.goals].sort((a, b) => {
        if (a.year !== b.year) {
          return a.year - b.year;
        }

        return a.month - b.month;
      }),
    }))
    .sort((a, b) => a.product_group.name.localeCompare(b.product_group.name));
}

export function Products() {
  const [productGroups, setProductGroups] = useState<ProductGroup[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [monthlyGoals, setMonthlyGoals] = useState<MonthlyGoal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showCreateGroupDialog, setShowCreateGroupDialog] = useState(false);
  const [showEditGroupDialog, setShowEditGroupDialog] = useState(false);
  const [showCreateProductDialog, setShowCreateProductDialog] = useState(false);
  const [showEditProductDialog, setShowEditProductDialog] = useState(false);
  const [showCreateGoalDialog, setShowCreateGoalDialog] = useState(false);
  const [showEditGoalDialog, setShowEditGoalDialog] = useState(false);

  // Notification and confirm modal states
  const [notification, setNotification] = useState<{
    isOpen: boolean;
    type: 'success' | 'error' | 'warning' | 'info';
    title: string;
    message: string;
  }>({ isOpen: false, type: 'success', title: '', message: '' });

  const [confirm, setConfirm] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: (() => void) | null;
    isDangerous?: boolean;
  }>({ isOpen: false, title: '', message: '', onConfirm: null });

  const closeConfirm = () => {
    setConfirm({ isOpen: false, title: '', message: '', onConfirm: null });
  };

  const [editingGroup, setEditingGroup] = useState<ProductGroup | null>(null);

  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [editingGoal, setEditingGoal] = useState<MonthlyGoal | null>(null);

  const [groupFormData, setGroupFormData] = useState({ name: '' });
  const [productFormData, setProductFormData] = useState({
    name: '',
    group_ids: [] as string[],
  });
  const [goalFormData, setGoalFormData] = useState(createEmptyGoalForm);
  const [selectedProducts, setSelectedProducts] = useState<number[]>([]);

  // Batch goals state
  const [showBatchGoalsDialog, setShowBatchGoalsDialog] = useState(false);
  const [batchGoals, setBatchGoals] = useState<BatchGoalForm[]>([createEmptyBatchGoal()]);
  const [batchProcessing, setBatchProcessing] = useState(false);
  const [batchDeleting, setBatchDeleting] = useState(false);
  const [selectedGoals, setSelectedGoals] = useState<Set<number>>(new Set());
  const [expandedGoalGroups, setExpandedGoalGroups] = useState<Set<number>>(new Set());

  useEffect(() => {
    void fetchData();
  }, []);

  const groupedMonthlyGoals = groupMonthlyGoals(monthlyGoals);
  const batchGoalsAreValid =
    batchGoals.length > 0 &&
    batchGoals.every(
      (goal) =>
        goal.product_group_id !== '' &&
        isPositiveIntegerString(goal.year) &&
        isPositiveIntegerString(goal.month) &&
        Number.parseInt(goal.month, 10) >= 1 &&
        Number.parseInt(goal.month, 10) <= 12 &&
        isPositiveIntegerString(goal.goal_quantity),
    );

  const resetGroupState = () => {
    setEditingGroup(null);
    setGroupFormData({ name: '' });
    setSelectedProducts([]);
  };

  const resetProductState = () => {
    setEditingProduct(null);
    setProductFormData({ name: '', group_ids: [] });
  };

  const resetGoalState = () => {
    setEditingGoal(null);
    setGoalFormData(createEmptyGoalForm());
  };

  const fetchData = async () => {
    setLoading(true);
    setError(null);

    try {
      const [groupsResponse, productsResponse, monthlyGoalsResponse] = await Promise.all([
        api.get('product-groups/'),
        api.get('products/'),
        api.get('monthly-goals/'),
      ]);

      setProductGroups(groupsResponse.data.product_groups || []);
      setProducts(productsResponse.data.products || []);
      setMonthlyGoals(monthlyGoalsResponse.data.monthly_goals || []);
    } catch (fetchError) {
      const errorMessage = getApiErrorMessage(fetchError, 'Error loading products data');

      console.error('Error fetching products data:', fetchError);
      setError(errorMessage);
    } finally {
      setLoading(false);
    }
  };

  const toggleProductSelection = (productId: number) => {
    setSelectedProducts((current) =>
      current.includes(productId)
        ? current.filter((id) => id !== productId)
        : [...current, productId],
    );
  };

  const toggleGroupSelection = (groupId: string) => {
    setProductFormData((current) => ({
      ...current,
      group_ids: current.group_ids.includes(groupId)
        ? current.group_ids.filter((id) => id !== groupId)
        : [...current.group_ids, groupId],
    }));
  };

  const handleCreateGroup = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    try {
      await api.post('product-groups/', {
        name: groupFormData.name.trim(),
      });

      setShowCreateGroupDialog(false);
      resetGroupState();
      await fetchData();
      setNotification({
        isOpen: true,
        type: 'success',
        title: 'Success',
        message: 'Product group created successfully',
      });
    } catch (requestError) {
      console.error('Error creating product group:', requestError);
      setNotification({
        isOpen: true,
        type: 'error',
        title: 'Error',
        message: getApiErrorMessage(requestError, 'Error creating product group'),
      });
    }
  };

  const openEditGroupDialog = async (group: ProductGroup) => {
    try {
      const response = await api.get(`product-groups/${group.id}/`);
      const groupData = response.data;

      setEditingGroup(groupData);
      setGroupFormData({ name: groupData.name });
      setSelectedProducts(groupData.products.map((product: EntityRef) => product.id));
      setShowEditGroupDialog(true);
    } catch (requestError) {
      console.error('Error fetching product group details:', requestError);
      setNotification({
        isOpen: true,
        type: 'error',
        title: 'Error',
        message: 'Error loading product group details',
      });
    }
  };

  const handleEditGroup = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!editingGroup) {
      return;
    }

    try {
      await api.put(`product-groups/${editingGroup.id}/`, {
        name: groupFormData.name.trim(),
        product_ids: selectedProducts,
      });

      setShowEditGroupDialog(false);
      resetGroupState();
      await fetchData();
      setNotification({
        isOpen: true,
        type: 'success',
        title: 'Success',
        message: 'Product group updated successfully',
      });
    } catch (requestError) {
      console.error('Error updating product group:', requestError);
      setNotification({
        isOpen: true,
        type: 'error',
        title: 'Error',
        message: getApiErrorMessage(requestError, 'Error updating product group'),
      });
    }
  };

  const handleDeleteGroup = async (groupId: number) => {
    setConfirm({
      isOpen: true,
      title: 'Delete Product Group',
      message: 'Are you sure you want to delete this product group? Products inside it will not be deleted.',
      isDangerous: true,
      onConfirm: async () => {
        try {
          await api.delete(`product-groups/${groupId}/`);
          await fetchData();
          closeConfirm();
          setNotification({
            isOpen: true,
            type: 'success',
            title: 'Success',
            message: 'Product group deleted successfully',
          });
        } catch (requestError) {
          console.error('Error deleting product group:', requestError);
          setNotification({
            isOpen: true,
            type: 'error',
            title: 'Error',
            message: getApiErrorMessage(requestError, 'Error deleting product group'),
          });
        }
      },
    });
  };

  const handleCreateProduct = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    try {
      await api.post('products/', {
        name: productFormData.name.trim(),
        group_ids: productFormData.group_ids.map((groupId) => Number.parseInt(groupId, 10)),
      });

      setShowCreateProductDialog(false);
      resetProductState();
      await fetchData();
      setNotification({
        isOpen: true,
        type: 'success',
        title: 'Success',
        message: 'Product created successfully',
      });
    } catch (requestError) {
      console.error('Error creating product:', requestError);
      setNotification({
        isOpen: true,
        type: 'error',
        title: 'Error',
        message: getApiErrorMessage(requestError, 'Error creating product'),
      });
    }
  };

  const openEditProductDialog = (product: Product) => {
    setEditingProduct(product);
    setProductFormData({
      name: product.name,
      group_ids: product.groups.map((group) => group.id.toString()),
    });
    setShowEditProductDialog(true);
  };

  const handleEditProduct = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!editingProduct) {
      return;
    }

    try {
      await api.put(`products/${editingProduct.id}/`, {
        name: productFormData.name.trim(),
        group_ids: productFormData.group_ids.map((groupId) => Number.parseInt(groupId, 10)),
      });

      setShowEditProductDialog(false);
      resetProductState();
      await fetchData();
      setNotification({
        isOpen: true,
        type: 'success',
        title: 'Success',
        message: 'Product updated successfully',
      });
    } catch (requestError) {
      console.error('Error updating product:', requestError);
      setNotification({
        isOpen: true,
        type: 'error',
        title: 'Error',
        message: getApiErrorMessage(requestError, 'Error updating product'),
      });
    }
  };

  const handleDeleteProduct = async (productId: number) => {
    setConfirm({
      isOpen: true,
      title: 'Delete Product',
      message: 'Are you sure you want to delete this product? This will also remove its sales history.',
      isDangerous: true,
      onConfirm: async () => {
        try {
          await api.delete(`products/${productId}/`);
          await fetchData();
          closeConfirm();
          setNotification({
            isOpen: true,
            type: 'success',
            title: 'Success',
            message: 'Product deleted successfully',
          });
        } catch (requestError) {
          console.error('Error deleting product:', requestError);
          setNotification({
            isOpen: true,
            type: 'error',
            title: 'Error',
            message: getApiErrorMessage(requestError, 'Error deleting product'),
          });
        }
      },
    });
  };

  const handleCreateGoal = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!goalFormData.product_group_id) {
      setNotification({
        isOpen: true,
        type: 'warning',
        title: 'Validation',
        message: 'Please select a product group',
      });
      return;
    }

    try {
      await api.post('monthly-goals/', {
        product_group_id: Number.parseInt(goalFormData.product_group_id, 10),
        year: goalFormData.year,
        month: goalFormData.month,
        goal_quantity: goalFormData.goal_quantity,
      });

      setShowCreateGoalDialog(false);
      resetGoalState();
      await fetchData();
      setNotification({
        isOpen: true,
        type: 'success',
        title: 'Success',
        message: 'Monthly goal created successfully',
      });
    } catch (requestError) {
      console.error('Error creating monthly goal:', requestError);
      setNotification({
        isOpen: true,
        type: 'error',
        title: 'Error',
        message: getApiErrorMessage(requestError, 'Error creating monthly goal'),
      });
    }
  };

  const openEditGoalDialog = (goal: MonthlyGoal) => {
    setEditingGoal(goal);
    setGoalFormData({
      product_group_id: goal.product_group.id.toString(),
      year: goal.year,
      month: goal.month,
      goal_quantity: goal.goal_quantity,
    });
    setShowEditGoalDialog(true);
  };

  const handleEditGoal = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!editingGoal) {
      return;
    }

    if (!goalFormData.product_group_id) {
      setNotification({
        isOpen: true,
        type: 'warning',
        title: 'Validation',
        message: 'Please select a product group',
      });
      return;
    }

    try {
      await api.put(`monthly-goals/${editingGoal.id}/`, {
        product_group_id: Number.parseInt(goalFormData.product_group_id, 10),
        year: goalFormData.year,
        month: goalFormData.month,
        goal_quantity: goalFormData.goal_quantity,
      });

      setShowEditGoalDialog(false);
      resetGoalState();
      await fetchData();
      setNotification({
        isOpen: true,
        type: 'success',
        title: 'Success',
        message: 'Monthly goal updated successfully',
      });
    } catch (requestError) {
      console.error('Error updating monthly goal:', requestError);
      setNotification({
        isOpen: true,
        type: 'error',
        title: 'Error',
        message: getApiErrorMessage(requestError, 'Error updating monthly goal'),
      });
    }
  };

  const handleDeleteGoal = async (goalId: number) => {
    setConfirm({
      isOpen: true,
      title: 'Delete Monthly Goal',
      message: 'Are you sure you want to delete this monthly goal?',
      isDangerous: true,
      onConfirm: async () => {
        try {
          await api.delete(`monthly-goals/${goalId}/`);
          await fetchData();
          closeConfirm();
          setNotification({
            isOpen: true,
            type: 'success',
            title: 'Success',
            message: 'Monthly goal deleted successfully',
          });
        } catch (requestError) {
          console.error('Error deleting monthly goal:', requestError);
          setNotification({
            isOpen: true,
            type: 'error',
            title: 'Error',
            message: getApiErrorMessage(requestError, 'Error deleting monthly goal'),
          });
        }
      },
    });
  };

  const handleBatchCreateGoals = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!batchGoalsAreValid) {
      setNotification({
        isOpen: true,
        type: 'error',
        title: 'Invalid Goals',
        message: 'Please complete every row with a product group, year, month, and a positive goal quantity.',
      });
      return;
    }

    setBatchProcessing(true);

    try {
      const goalsData = batchGoals.map(goal => ({
        product_group: Number.parseInt(goal.product_group_id, 10),
        year: Number.parseInt(goal.year, 10),
        month: Number.parseInt(goal.month, 10),
        goal_quantity: Number.parseInt(goal.goal_quantity, 10),
      }));

      const response = await api.post('monthly-goals/batch/', { goals: goalsData });

      await fetchData();

      // Show results summary
      const { created, updated, failed } = response.data;
      setNotification({
        isOpen: true,
        type: failed > 0 ? 'warning' : 'success',
        title: 'Batch Processing Complete',
        message: `Created: ${created}, Updated: ${updated}, Failed: ${failed}`,
      });

      // Reset form and close dialog
      setBatchGoals([createEmptyBatchGoal()]);
      setShowBatchGoalsDialog(false);

    } catch (requestError) {
      console.error('Error creating batch goals:', requestError);
      setNotification({
        isOpen: true,
        type: 'error',
        title: 'Batch Creation Failed',
        message: getApiErrorMessage(requestError, 'Error creating batch goals'),
      });
    } finally {
      setBatchProcessing(false);
    }
  };

  const handleBatchDeleteGoals = async () => {
    if (selectedGoals.size === 0) {
      setNotification({
        isOpen: true,
        type: 'error',
        title: 'No Goals Selected',
        message: 'Please select at least one goal to delete',
      });
      return;
    }

    const selectedGoalIds = Array.from(selectedGoals);

    setConfirm({
      isOpen: true,
      title: 'Delete Multiple Goals',
      message: `Are you sure you want to delete ${selectedGoalIds.length} goal${selectedGoalIds.length !== 1 ? 's' : ''}? This action cannot be undone.`,
      isDangerous: true,
      onConfirm: async () => {
        setBatchDeleting(true);

        try {
          const response = await api.post('monthly-goals/batch/delete/', {
            goal_ids: selectedGoalIds,
          });

          await fetchData();

          const { deleted, failed } = response.data;
          const failedResults = response.data.results?.filter(
            (result: { status: string }) => result.status === 'FAILED',
          ) || [];
          const failureDetails = failedResults
            .slice(0, 3)
            .map((result: { goal_id: number | string; error?: string }) => `${result.goal_id}: ${result.error}`)
            .join('; ');

          closeConfirm();
          setNotification({
            isOpen: true,
            type: failed > 0 ? 'warning' : 'success',
            title: 'Batch Deletion Complete',
            message: failureDetails
              ? `Deleted: ${deleted}, Failed: ${failed}. ${failureDetails}`
              : `Deleted: ${deleted}, Failed: ${failed}`,
          });

          // Clear selection
          setSelectedGoals(new Set());

        } catch (error) {
          console.error('Error deleting batch goals:', error);
          setNotification({
            isOpen: true,
            type: 'error',
            title: 'Batch Deletion Failed',
            message: getApiErrorMessage(error, 'Error deleting goals'),
          });
        } finally {
          setBatchDeleting(false);
        }
      },
    });
  };

  const toggleGoalSelection = (goalId: number) => {
    const newSelected = new Set(selectedGoals);
    if (newSelected.has(goalId)) {
      newSelected.delete(goalId);
    } else {
      newSelected.add(goalId);
    }
    setSelectedGoals(newSelected);
  };

  const selectAllGoals = () => {
    const allGoalIds = new Set<number>();
    groupedMonthlyGoals.forEach(grouped => {
      grouped.goals.forEach(goal => allGoalIds.add(goal.id));
    });
    setSelectedGoals(allGoalIds);
  };

  const clearSelection = () => {
    setSelectedGoals(new Set());
  };

  const toggleGoalGroupExpansion = (groupId: number) => {
    setExpandedGoalGroups((current) => {
      const next = new Set(current);
      if (next.has(groupId)) {
        next.delete(groupId);
      } else {
        next.add(groupId);
      }

      return next;
    });
  };

  const removeBatchGoalRow = (index: number) => {
    if (batchGoals.length > 1) {
      setBatchGoals(batchGoals.filter((_, i) => i !== index));
    }
  };

  const addBatchGoalRow = () => {
    setBatchGoals((current) => [
      ...current,
      createEmptyBatchGoal(),
    ]);
  };

  const updateBatchGoal = (index: number, field: keyof BatchGoalForm, value: string) => {
    const updatedGoals = [...batchGoals];
    updatedGoals[index] = { ...updatedGoals[index], [field]: value };
    setBatchGoals(updatedGoals);
  };

  const renderGroupChecklist = () => {
    if (productGroups.length === 0) {
      return (
        <p className="text-sm text-muted-foreground">
          Create a product group first, then you can assign products to it.
        </p>
      );
    }

    return (
      <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border p-3">
        {productGroups.map((group) => {
          const isChecked = productFormData.group_ids.includes(group.id.toString());

          return (
            <label
              key={group.id}
              className="flex cursor-pointer items-center justify-between gap-3 rounded-md border px-3 py-2 hover:bg-muted/40"
            >
              <span className="text-sm">{group.name}</span>
              <input
                type="checkbox"
                checked={isChecked}
                onChange={() => toggleGroupSelection(group.id.toString())}
              />
            </label>
          );
        })}
      </div>
    );
  };

  const renderProductChecklist = () => {
    if (products.length === 0) {
      return (
        <p className="text-sm text-muted-foreground">
          Create products first, then assign them to this group.
        </p>
      );
    }

    return (
      <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border p-3">
        {products.map((product) => {
          const isChecked = selectedProducts.includes(product.id);

          return (
            <label
              key={product.id}
              className="flex cursor-pointer items-center justify-between gap-3 rounded-md border px-3 py-2 hover:bg-muted/40"
            >
              <span className="text-sm">{product.name}</span>
              <input
                type="checkbox"
                checked={isChecked}
                onChange={() => toggleProductSelection(product.id)}
              />
            </label>
          );
        })}
      </div>
    );
  };

  const renderGoalForm = (submitLabel: string, onSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>) => (
    <form onSubmit={onSubmit} className="space-y-4">
      <div>
        <Label htmlFor="goal_product_group">Product Group</Label>
        <Select
          value={goalFormData.product_group_id}
          onValueChange={(value) =>
            setGoalFormData((current) => ({ ...current, product_group_id: value }))
          }
        >
          <SelectTrigger id="goal_product_group">
            <SelectValue placeholder="Select product group" />
          </SelectTrigger>
          <SelectContent>
            {productGroups.map((group) => (
              <SelectItem key={group.id} value={group.id.toString()}>
                {group.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <Label htmlFor="goal_year">Year</Label>
          <Input
            id="goal_year"
            type="number"
            value={goalFormData.year}
            onChange={(event) =>
              setGoalFormData((current) => ({
                ...current,
                year: Number(event.target.value || 0),
              }))
            }
            required
          />
        </div>

        <div>
          <Label htmlFor="goal_month">Month</Label>
          <Select
            value={goalFormData.month.toString()}
            onValueChange={(value) =>
              setGoalFormData((current) => ({
                ...current,
                month: Number.parseInt(value, 10),
              }))
            }
          >
            <SelectTrigger id="goal_month">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Array.from({ length: 12 }, (_, index) => index + 1).map((month) => (
                <SelectItem key={month} value={month.toString()}>
                  {getMonthName(month)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div>
        <Label htmlFor="goal_quantity">Goal Quantity</Label>
        <Input
          id="goal_quantity"
          type="number"
          value={goalFormData.goal_quantity}
          onChange={(event) =>
            setGoalFormData((current) => ({
              ...current,
              goal_quantity: Number(event.target.value || 0),
            }))
          }
          required
        />
      </div>

      <Button type="submit" className="w-full">
        {submitLabel}
      </Button>
    </form>
  );

  if (loading) {
    return <div className="flex h-64 items-center justify-center">Loading...</div>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Products Management</h1>
        <p className="text-muted-foreground">
          Manage product groups, products, and monthly goals used for KPI computation.
        </p>
      </div>

      {error && (
        <Card className="border-red-200">
          <CardContent className="pt-6">
            <p className="text-sm text-red-600">{error}</p>
          </CardContent>
        </Card>
      )}

      <Tabs defaultValue="groups" className="space-y-4">
        <TabsList>
          <TabsTrigger value="groups">Product Groups</TabsTrigger>
          <TabsTrigger value="products">Products</TabsTrigger>
          <TabsTrigger value="monthly-goals">Monthly Goals</TabsTrigger>
        </TabsList>

        <TabsContent value="groups" className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Product Groups</h2>

            <Dialog
              open={showCreateGroupDialog}
              onOpenChange={(open) => {
                setShowCreateGroupDialog(open);
                if (!open) {
                  resetGroupState();
                }
              }}
            >
              <DialogTrigger asChild>
                <Button>
                  <Plus className="mr-2 h-4 w-4" />
                  Add Group
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Create Product Group</DialogTitle>
                </DialogHeader>
                <form onSubmit={handleCreateGroup} className="space-y-4">
                  <div>
                    <Label htmlFor="group_name">Group Name</Label>
                    <Input
                      id="group_name"
                      value={groupFormData.name}
                      onChange={(event) =>
                        setGroupFormData({ name: event.target.value })
                      }
                      required
                    />
                  </div>
                  <Button type="submit" className="w-full">
                    Create Group
                  </Button>
                </form>
              </DialogContent>
            </Dialog>
          </div>

          <Dialog
            open={showEditGroupDialog}
            onOpenChange={(open) => {
              setShowEditGroupDialog(open);
              if (!open) {
                resetGroupState();
              }
            }}
          >
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Edit Product Group</DialogTitle>
              </DialogHeader>
              <form onSubmit={handleEditGroup} className="space-y-4">
                <div>
                  <Label htmlFor="edit_group_name">Group Name</Label>
                  <Input
                    id="edit_group_name"
                    value={groupFormData.name}
                    onChange={(event) =>
                      setGroupFormData({ name: event.target.value })
                    }
                    required
                  />
                </div>

                <div>
                  <Label>Products in this group</Label>
                  {renderProductChecklist()}
                </div>

                <Button type="submit" className="w-full">
                  Update Group
                </Button>
              </form>
            </DialogContent>
          </Dialog>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Folder className="h-5 w-5" />
                Product Groups
              </CardTitle>
            </CardHeader>
            <CardContent>
              {productGroups.length === 0 ? (
                <p className="py-8 text-center text-muted-foreground">
                  No product groups found. Create your first group above.
                </p>
              ) : (
                <div className="space-y-4">
                  {productGroups.map((group) => (
                    <div
                      key={group.id}
                      className="flex items-center justify-between rounded-lg border p-4"
                    >
                      <div>
                        <p className="font-medium">{group.name}</p>
                        <p className="text-sm text-muted-foreground">
                          {group.product_count ?? 0} product
                          {(group.product_count ?? 0) !== 1 ? 's' : ''}
                        </p>
                      </div>

                      <div className="flex gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openEditGroupDialog(group)}
                        >
                          <Edit className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleDeleteGroup(group.id)}
                          className="text-red-600 hover:text-red-700"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="products" className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Products</h2>

            <Dialog
              open={showCreateProductDialog}
              onOpenChange={(open) => {
                setShowCreateProductDialog(open);
                if (!open) {
                  resetProductState();
                }
              }}
            >
              <DialogTrigger asChild>
                <Button>
                  <Plus className="mr-2 h-4 w-4" />
                  Add Product
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Create Product</DialogTitle>
                </DialogHeader>
                <form onSubmit={handleCreateProduct} className="space-y-4">
                  <div>
                    <Label htmlFor="product_name">Product Name</Label>
                    <Input
                      id="product_name"
                      value={productFormData.name}
                      onChange={(event) =>
                        setProductFormData((current) => ({
                          ...current,
                          name: event.target.value,
                        }))
                      }
                      required
                    />
                  </div>

                  <div>
                    <Label>Assigned product groups</Label>
                    {renderGroupChecklist()}
                    <p className="mt-2 text-sm text-muted-foreground">
                      A product can belong to one or multiple product groups.
                    </p>
                  </div>

                  <Button type="submit" className="w-full">
                    Create Product
                  </Button>
                </form>
              </DialogContent>
            </Dialog>
          </div>

          <Dialog
            open={showEditProductDialog}
            onOpenChange={(open) => {
              setShowEditProductDialog(open);
              if (!open) {
                resetProductState();
              }
            }}
          >
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Edit Product</DialogTitle>
              </DialogHeader>
              <form onSubmit={handleEditProduct} className="space-y-4">
                <div>
                  <Label htmlFor="edit_product_name">Product Name</Label>
                  <Input
                    id="edit_product_name"
                    value={productFormData.name}
                    onChange={(event) =>
                      setProductFormData((current) => ({
                        ...current,
                        name: event.target.value,
                      }))
                    }
                    required
                  />
                </div>

                <div>
                  <Label>Assigned product groups</Label>
                  {renderGroupChecklist()}
                </div>

                <Button type="submit" className="w-full">
                  Update Product
                </Button>
              </form>
            </DialogContent>
          </Dialog>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Package className="h-5 w-5" />
                Products
              </CardTitle>
            </CardHeader>
            <CardContent>
              {products.length === 0 ? (
                <p className="py-8 text-center text-muted-foreground">
                  No products found. Create your first product above.
                </p>
              ) : (
                <div className="space-y-4">
                  {products.map((product) => (
                    <div
                      key={product.id}
                      className="flex items-center justify-between rounded-lg border p-4"
                    >
                      <div>
                        <p className="font-medium">{product.name}</p>
                        <p className="text-sm text-muted-foreground">
                          Groups:{' '}
                          {product.groups.length > 0
                            ? product.groups.map((group) => group.name).join(', ')
                            : 'No groups assigned'}
                        </p>
                      </div>

                      <div className="flex gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openEditProductDialog(product)}
                        >
                          <Edit className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleDeleteProduct(product.id)}
                          className="text-red-600 hover:text-red-700"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="monthly-goals" className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold">Monthly Goals</h2>
              <p className="text-sm text-muted-foreground">
                Goals are grouped by product group so each group keeps all of its monthly targets in one place.
              </p>
            </div>

            <Dialog
              open={showCreateGoalDialog}
              onOpenChange={(open) => {
                setShowCreateGoalDialog(open);
                if (!open) {
                  resetGoalState();
                }
              }}
            >
              <DialogTrigger asChild>
                <Button>
                  <Plus className="mr-2 h-4 w-4" />
                  Add Goal
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Create Monthly Goal</DialogTitle>
                </DialogHeader>
                {renderGoalForm('Create Goal', handleCreateGoal)}
              </DialogContent>
            </Dialog>

            <Dialog
              open={showBatchGoalsDialog}
              onOpenChange={(open) => {
                setShowBatchGoalsDialog(open);
                if (!open) {
                  setBatchGoals([createEmptyBatchGoal()]);
                }
              }}
            >
              <DialogTrigger asChild>
                <Button variant="outline">
                  <Plus className="mr-2 h-4 w-4" />
                  Add Multiple Goals
                </Button>
              </DialogTrigger>
              <DialogContent className="max-h-[90vh] max-w-7xl overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>Create Multiple Monthly Goals</DialogTitle>
                </DialogHeader>
                <form onSubmit={handleBatchCreateGoals} className="space-y-4">
                  <div className="space-y-3">
                    {batchGoals.map((goal, index) => (
                      <div key={index} className="flex items-end gap-3 rounded-lg border p-4">
                        <div className="flex-1">
                          <Label htmlFor={`batch-group-${index}`}>Product Group</Label>
                          <Select
                            value={goal.product_group_id}
                            onValueChange={(value) => updateBatchGoal(index, 'product_group_id', value)}
                          >
                            <SelectTrigger>
                              <SelectValue placeholder="Select group" />
                            </SelectTrigger>
                            <SelectContent>
                              {productGroups.map((group) => (
                                <SelectItem key={group.id} value={group.id.toString()}>
                                  {group.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="w-24">
                          <Label htmlFor={`batch-year-${index}`}>Year</Label>
                          <Input
                            id={`batch-year-${index}`}
                            type="number"
                            placeholder="2026"
                            value={goal.year}
                            onChange={(e) => updateBatchGoal(index, 'year', e.target.value)}
                            min="1"
                          />
                        </div>
                        <div className="w-32">
                          <Label htmlFor={`batch-month-${index}`}>Month</Label>
                          <Select
                            value={goal.month}
                            onValueChange={(value) => updateBatchGoal(index, 'month', value)}
                          >
                            <SelectTrigger>
                              <SelectValue placeholder="Month" />
                            </SelectTrigger>
                            <SelectContent>
                              {MONTH_NAMES.map((monthName, monthIndex) => (
                                <SelectItem key={monthIndex + 1} value={(monthIndex + 1).toString()}>
                                  {monthName}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="w-32">
                          <Label htmlFor={`batch-quantity-${index}`}>Goal</Label>
                          <Input
                            id={`batch-quantity-${index}`}
                            type="number"
                            placeholder="100"
                            value={goal.goal_quantity}
                            onChange={(e) => updateBatchGoal(index, 'goal_quantity', e.target.value)}
                            min="0"
                          />
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => removeBatchGoalRow(index)}
                          disabled={batchGoals.length === 1}
                          className="text-red-600 hover:text-red-700"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center justify-between">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={addBatchGoalRow}
                    >
                      <Plus className="mr-2 h-4 w-4" />
                      Add Another Goal
                    </Button>

                    <div className="flex gap-3">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setShowBatchGoalsDialog(false)}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="submit"
                        disabled={batchProcessing || !batchGoalsAreValid}
                      >
                        {batchProcessing ? 'Saving...' : 'Save All Goals'}
                      </Button>
                    </div>
                  </div>
                </form>
              </DialogContent>
            </Dialog>
          </div>

          <Dialog
            open={showEditGoalDialog}
            onOpenChange={(open) => {
              setShowEditGoalDialog(open);
              if (!open) {
                resetGoalState();
              }
            }}
          >
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Edit Monthly Goal</DialogTitle>
              </DialogHeader>
              {renderGoalForm('Update Goal', handleEditGoal)}
            </DialogContent>
          </Dialog>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="flex items-center gap-2">
                  <TrendingUp className="h-5 w-5" />
                  Monthly Goals by Product Group
                </CardTitle>
                {selectedGoals.size > 0 && (
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={clearSelection}
                    >
                      Clear Selection ({selectedGoals.size})
                    </Button>
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={handleBatchDeleteGoals}
                      disabled={batchDeleting}
                    >
                      <Trash2 className="h-4 w-4 mr-2" />
                      Delete Selected
                    </Button>
                  </div>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {groupedMonthlyGoals.length === 0 ? (
                <p className="py-8 text-center text-muted-foreground">
                  No monthly goals found. Create your first goal above.
                </p>
              ) : (
                <div className="space-y-4">
                  {groupedMonthlyGoals.length > 0 && (
                    <div className="flex items-center gap-2 pb-2 border-b">
                      <input
                        type="checkbox"
                        id="select-all-goals"
                        checked={selectedGoals.size === groupedMonthlyGoals.reduce((total, group) => total + group.goals.length, 0) && selectedGoals.size > 0}
                        onChange={(e) => {
                          if (e.target.checked) {
                            selectAllGoals();
                          } else {
                            clearSelection();
                          }
                        }}
                        className="rounded"
                      />
                      <label htmlFor="select-all-goals" className="text-sm font-medium">
                        Select All Goals
                      </label>
                    </div>
                  )}
                  {groupedMonthlyGoals.map((groupedGoals) => {
                    const groupId = groupedGoals.product_group.id;
                    const isExpanded = expandedGoalGroups.has(groupId);
                    const visibleGoals = isExpanded
                      ? groupedGoals.goals
                      : groupedGoals.goals.slice(0, INITIAL_VISIBLE_GOALS_PER_GROUP);
                    const hiddenGoalCount = groupedGoals.goals.length - visibleGoals.length;

                    return (
                      <div
                        key={groupId}
                        className="rounded-lg border p-4"
                      >
                        <div className="mb-4 flex items-start justify-between gap-4">
                          <div>
                            <p className="font-medium">{groupedGoals.product_group.name}</p>
                            <p className="text-sm text-muted-foreground">
                              {groupedGoals.goals.length} monthly goal
                              {groupedGoals.goals.length !== 1 ? 's' : ''} configured
                            </p>
                          </div>
                        </div>

                        <div className="space-y-3">
                          {visibleGoals.map((goal) => (
                            <div
                              key={goal.id}
                              className="flex items-center justify-between rounded-md bg-muted/30 px-4 py-3"
                            >
                              <div className="flex items-center gap-3">
                                <input
                                  type="checkbox"
                                  checked={selectedGoals.has(goal.id)}
                                  onChange={() => toggleGoalSelection(goal.id)}
                                  className="rounded"
                                />
                                <div>
                                  <p className="font-medium">
                                    {getMonthName(goal.month)} {goal.year}
                                  </p>
                                  <p className="text-sm text-muted-foreground">
                                    Goal quantity: {goal.goal_quantity}
                                  </p>
                                </div>
                              </div>

                              <div className="flex gap-2">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => openEditGoalDialog(goal)}
                                >
                                  <Edit className="h-4 w-4" />
                                </Button>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleDeleteGoal(goal.id)}
                                  className="text-red-600 hover:text-red-700"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </div>
                            </div>
                          ))}
                        </div>

                        {groupedGoals.goals.length > INITIAL_VISIBLE_GOALS_PER_GROUP && (
                          <div className="mt-4 flex justify-center">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => toggleGoalGroupExpansion(groupId)}
                            >
                              {isExpanded ? 'Show less' : `Show more (${hiddenGoalCount})`}
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

      </Tabs>

      <NotificationModal
        isOpen={notification.isOpen}
        type={notification.type}
        title={notification.title}
        message={notification.message}
        onClose={() => setNotification({ ...notification, isOpen: false })}
        autoCloseDelay={notification.type === 'success' ? 3000 : undefined}
      />

      <ConfirmModal
        isOpen={confirm.isOpen}
        title={confirm.title}
        message={confirm.message}
        isDangerous={confirm.isDangerous}
        isLoading={batchDeleting}
        confirmText="Delete"
        onConfirm={() => confirm.onConfirm?.()}
        onCancel={closeConfirm}
      />
    </div>
  );
}
